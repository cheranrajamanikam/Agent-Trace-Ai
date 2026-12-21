from __future__ import annotations

import json
from typing import Any

from sqlalchemy.orm import Session

from app.analysis.ai_provider import get_ai_provider
from app.analysis.deterministic import analyze_trace_deterministically
from app.models.entities import Evaluation, EvaluationRun, Trace


def _evaluate_criterion(criterion: dict[str, Any], trace: Trace) -> dict[str, Any]:
    ctype = criterion.get("type", "")
    config = criterion.get("config") or {}
    spans = trace.spans or []
    passed = False
    score = 0.0
    evidence = ""

    if ctype == "output_presence":
        out = trace.output_data
        non_empty = out is not None and (
            (isinstance(out, str) and out.strip() != "")
            or (isinstance(out, (dict, list)) and len(out) > 0)
            or isinstance(out, (int, float, bool))
        )
        passed = non_empty
        score = 1.0 if passed else 0.0
        evidence = "Non-empty output recorded." if passed else "Trace output is missing or empty."

    elif ctype == "expected_output_contains":
        expected = str(config.get("text", "")).strip()
        case_sensitive = bool(config.get("case_sensitive", False))
        out_str = (
            trace.output_data
            if isinstance(trace.output_data, str)
            else json.dumps(trace.output_data, default=str)
        )
        haystack = out_str if case_sensitive else out_str.lower()
        needle = expected if case_sensitive else expected.lower()
        passed = bool(needle) and needle in haystack
        score = 1.0 if passed else 0.0
        evidence = (
            f"Found '{expected}' in output."
            if passed
            else f"Expected substring '{expected}' not found in output."
        )

    elif ctype == "tool_execution_success":
        tool_spans = [s for s in spans if s.span_type == "tool"]
        if not tool_spans:
            passed = True
            score = 1.0
            evidence = "No tool spans recorded in trace."
        else:
            ok = sum(1 for s in tool_spans if s.status == "success")
            score = round(ok / len(tool_spans), 3)
            passed = ok == len(tool_spans)
            evidence = f"{ok}/{len(tool_spans)} tool spans succeeded."

    elif ctype == "max_duration_ms":
        threshold = float(config.get("threshold_ms", 5000))
        actual = trace.duration_ms
        if actual is None:
            passed = False
            score = 0.0
            evidence = "Trace duration_ms is missing."
        else:
            passed = actual <= threshold
            score = 1.0 if passed else max(0.0, round(threshold / actual, 3)) if actual > 0 else 0.0
            evidence = f"Duration {round(actual, 2)} ms vs threshold {round(threshold, 2)} ms."

    elif ctype == "no_errors":
        err_spans = [s for s in spans if s.status in {"error", "timeout"}]
        passed = trace.status not in {"error", "timeout"} and len(err_spans) == 0
        score = 1.0 if passed else 0.0
        evidence = (
            "No trace or span errors detected."
            if passed
            else f"Trace status='{trace.status}', error_spans={len(err_spans)}."
        )

    elif ctype == "required_output_fields":
        fields = [str(f) for f in config.get("fields", []) if str(f).strip()]
        if isinstance(trace.output_data, dict):
            present = [f for f in fields if f in trace.output_data and trace.output_data[f] is not None]
            score = round(len(present) / len(fields), 3) if fields else 1.0
            passed = len(present) == len(fields)
            missing = [f for f in fields if f not in present]
            evidence = (
                "All required output fields present."
                if passed
                else f"Missing output fields: {missing}."
            )
        else:
            passed = False
            score = 0.0
            evidence = "Trace output_data is not a JSON object."

    else:
        passed = False
        score = 0.0
        evidence = f"Unsupported deterministic criterion type: {ctype}"

    return {
        "criterion_id": criterion.get("id", ctype),
        "criterion_name": criterion.get("name", ctype),
        "type": ctype,
        "weight": float(criterion.get("weight", 1.0)),
        "passed": passed,
        "score": round(score, 3),
        "evidence": evidence,
    }


async def run_evaluation(
    db: Session,
    evaluation: Evaluation,
    traces: list[Trace],
) -> EvaluationRun:
    criteria = evaluation.criteria_json or []
    results: list[dict[str, Any]] = []
    passed_traces = 0
    total_weighted_score = 0.0

    provider = get_ai_provider() if evaluation.use_ai_judge else None

    for trace in traces:
        criterion_results: list[dict[str, Any]] = []
        weight_sum = 0.0
        weighted_score_sum = 0.0

        for criterion in criteria:
            if criterion.get("type") == "gemini_rubric":
                if provider and provider.is_configured():
                    det_findings = analyze_trace_deterministically(trace, trace.spans or [])
                    ai_res = await provider.analyze_trace(trace, trace.spans or [], det_findings)
                    ok = ai_res.status == "completed"
                    res = {
                        "criterion_id": criterion.get("id", "gemini_rubric"),
                        "criterion_name": criterion.get("name", "Gemini Rubric"),
                        "type": "gemini_rubric",
                        "weight": float(criterion.get("weight", 1.0)),
                        "passed": ok,
                        "score": 1.0 if ok else 0.0,
                        "evidence": ai_res.summary or ai_res.status,
                    }
                else:
                    res = {
                        "criterion_id": criterion.get("id", "gemini_rubric"),
                        "criterion_name": criterion.get("name", "Gemini Rubric"),
                        "type": "gemini_rubric",
                        "weight": float(criterion.get("weight", 1.0)),
                        "passed": False,
                        "score": 0.0,
                        "evidence": "Skipped: GEMINI_API_KEY is not configured.",
                    }
            else:
                res = _evaluate_criterion(criterion, trace)

            criterion_results.append(res)
            w = float(res["weight"])
            weight_sum += w
            weighted_score_sum += w * float(res["score"])

        trace_score = round(weighted_score_sum / weight_sum, 3) if weight_sum > 0 else 0.0
        trace_passed = all(c["passed"] for c in criterion_results) if criterion_results else False
        if trace_passed:
            passed_traces += 1
        total_weighted_score += trace_score

        results.append(
            {
                "trace_id": trace.id,
                "trace_name": trace.name,
                "trace_status": trace.status,
                "duration_ms": trace.duration_ms,
                "passed": trace_passed,
                "score": trace_score,
                "criteria": criterion_results,
            }
        )

    avg_score = round(total_weighted_score / len(traces), 3) if traces else 0.0
    run = EvaluationRun(
        evaluation_id=evaluation.id,
        workspace_id=evaluation.workspace_id,
        status="completed",
        total_traces=len(traces),
        passed_traces=passed_traces,
        average_score=avg_score,
        results_json=results,
    )
    db.add(run)
    db.commit()
    db.refresh(run)
    return run
