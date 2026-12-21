from __future__ import annotations

import json
from typing import Any

from sqlalchemy.orm import Session

from app.models.entities import RegressionRun, RegressionTest, Trace
from app.schemas.schemas import RegressionExpectations


def build_expectations_from_trace(
    trace: Trace,
    max_duration_ms: float | None = None,
) -> RegressionExpectations:
    forbid_errors: list[str] = []
    if trace.error_type:
        forbid_errors.append(trace.error_type)
    for s in trace.spans or []:
        if s.error_type and s.error_type not in forbid_errors:
            forbid_errors.append(s.error_type)

    required_keys: list[str] = []
    if isinstance(trace.output_data, dict):
        required_keys = list(trace.output_data.keys())[:6]

    computed_max_dur = max_duration_ms
    if computed_max_dur is None and trace.duration_ms is not None:
        computed_max_dur = round(max(trace.duration_ms * 1.5, 1000.0), 0)

    return RegressionExpectations(
        expect_status="success",
        max_duration_ms=computed_max_dur,
        forbid_error_types=forbid_errors,
        require_all_tools_succeed=True,
        required_output_keys=required_keys,
        output_contains=[],
        min_spans=1 if (trace.spans or []) else None,
    )


def run_regression_test(
    db: Session,
    test: RegressionTest,
    trace: Trace,
) -> RegressionRun:
    exp = RegressionExpectations.model_validate(test.expectations_json or {})
    assertions: list[dict[str, Any]] = []
    spans = trace.spans or []

    def check(name: str, passed: bool, expected: Any, actual: Any, evidence: str) -> None:
        assertions.append(
            {
                "name": name,
                "passed": bool(passed),
                "expected": expected,
                "actual": actual,
                "evidence": evidence,
            }
        )

    # 1. Expected trace status
    check(
        "trace_status",
        trace.status == exp.expect_status,
        exp.expect_status,
        trace.status,
        f"Trace '{trace.name}' ended with status '{trace.status}'.",
    )

    # 2. Max duration
    if exp.max_duration_ms is not None:
        actual_dur = trace.duration_ms
        passed = actual_dur is not None and actual_dur <= exp.max_duration_ms
        check(
            "max_duration_ms",
            passed,
            f"<= {exp.max_duration_ms} ms",
            f"{actual_dur} ms" if actual_dur is not None else "missing",
            f"Measured duration was {actual_dur} ms against threshold {exp.max_duration_ms} ms.",
        )

    # 3. Forbidden error types
    if exp.forbid_error_types:
        observed = set()
        if trace.error_type:
            observed.add(trace.error_type)
        for s in spans:
            if s.error_type:
                observed.add(s.error_type)
        hits = sorted(observed.intersection(set(exp.forbid_error_types)))
        check(
            "forbidden_error_types",
            len(hits) == 0,
            f"none of {exp.forbid_error_types}",
            hits if hits else "none",
            "No forbidden errors detected." if not hits else f"Observed forbidden errors: {hits}.",
        )

    # 4. All tool calls succeed
    if exp.require_all_tools_succeed:
        failed_tools = [
            f"{s.tool_name or s.name} ({s.status})"
            for s in spans
            if s.span_type == "tool" and s.status in {"error", "timeout"}
        ]
        check(
            "all_tools_succeed",
            len(failed_tools) == 0,
            "0 failed tool spans",
            f"{len(failed_tools)} failed",
            "All tool spans succeeded."
            if not failed_tools
            else f"Failed tool spans: {', '.join(failed_tools)}.",
        )

    # 5. Required output keys
    if exp.required_output_keys:
        if isinstance(trace.output_data, dict):
            missing = [k for k in exp.required_output_keys if k not in trace.output_data]
            check(
                "required_output_keys",
                len(missing) == 0,
                exp.required_output_keys,
                list(trace.output_data.keys()),
                "All required output keys present."
                if not missing
                else f"Missing keys in output_data: {missing}.",
            )
        else:
            check(
                "required_output_keys",
                False,
                exp.required_output_keys,
                type(trace.output_data).__name__,
                "Trace output_data is not a JSON object containing expected keys.",
            )

    # 6. Output substring matching
    if exp.output_contains:
        out_text = (
            trace.output_data
            if isinstance(trace.output_data, str)
            else json.dumps(trace.output_data, default=str)
        ).lower()
        missing_terms = [t for t in exp.output_contains if t.lower() not in out_text]
        check(
            "output_contains",
            len(missing_terms) == 0,
            exp.output_contains,
            "all present" if not missing_terms else f"missing {missing_terms}",
            "All expected substrings found in output."
            if not missing_terms
            else f"Output did not contain: {missing_terms}.",
        )

    # 7. Minimum span count
    if exp.min_spans is not None:
        check(
            "min_spans",
            len(spans) >= exp.min_spans,
            f">= {exp.min_spans}",
            len(spans),
            f"Recorded {len(spans)} spans.",
        )

    passed_count = sum(1 for a in assertions if a["passed"])
    all_passed = passed_count == len(assertions)
    summary = (
        f"PASSED ({passed_count}/{len(assertions)} assertions) against trace '{trace.name}'."
        if all_passed
        else f"FAILED ({passed_count}/{len(assertions)} assertions) against trace '{trace.name}'."
    )

    run = RegressionRun(
        regression_test_id=test.id,
        workspace_id=test.workspace_id,
        evaluated_trace_id=trace.id,
        passed=all_passed,
        assertion_results_json=assertions,
        summary=summary,
    )
    db.add(run)
    db.commit()
    db.refresh(run)
    return run
