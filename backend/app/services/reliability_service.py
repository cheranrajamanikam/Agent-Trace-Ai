from __future__ import annotations

import statistics
from collections import Counter
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.entities import EvaluationRun, RegressionRun, Trace

SCORING_VERSION = "v1.0"
COMPONENT_WEIGHTS = {
    "failure_rate": 0.30,
    "tool_reliability": 0.20,
    "latency_stability": 0.15,
    "retry_discipline": 0.15,
    "regression_health": 0.10,
    "evaluation_quality": 0.10,
}


def compute_reliability_index(
    db: Session,
    workspace_id: str,
    project_id: str | None = None,
) -> dict[str, Any]:
    stmt = (
        select(Trace)
        .options(selectinload(Trace.spans))
        .where(Trace.workspace_id == workspace_id)
    )
    if project_id:
        stmt = stmt.where(Trace.project_id == project_id)
    traces = db.execute(stmt.order_by(Trace.start_time.asc())).scalars().all()

    reg_runs = (
        db.execute(select(RegressionRun).where(RegressionRun.workspace_id == workspace_id))
        .scalars()
        .all()
    )
    eval_runs = (
        db.execute(select(EvaluationRun).where(EvaluationRun.workspace_id == workspace_id))
        .scalars()
        .all()
    )

    reg_score_global = (
        (sum(1 for r in reg_runs if r.passed) / len(reg_runs)) * 100.0
        if reg_runs
        else None
    )
    eval_score_global = (
        statistics.mean([r.average_score * 100.0 for r in eval_runs])
        if eval_runs
        else None
    )

    by_agent: dict[str, list[Trace]] = {}
    for t in traces:
        key = t.agent_name or t.name
        by_agent.setdefault(key, []).append(t)

    agents_out: list[dict[str, Any]] = []
    for agent_name, agent_traces in sorted(by_agent.items()):
        n = len(agent_traces)
        failed = sum(1 for t in agent_traces if t.status in {"error", "timeout"})
        failure_comp = round(max(0.0, (1.0 - failed / n) * 100.0), 1)

        tool_spans = [s for t in agent_traces for s in t.spans if s.span_type == "tool"]
        failed_tools = sum(1 for s in tool_spans if s.status in {"error", "timeout"})
        tool_comp = (
            round(max(0.0, (1.0 - failed_tools / len(tool_spans)) * 100.0), 1)
            if tool_spans
            else 100.0
        )

        durs = [float(t.duration_ms) for t in agent_traces if t.duration_ms is not None]
        if len(durs) >= 2 and statistics.mean(durs) > 0:
            cv = statistics.pstdev(durs) / statistics.mean(durs)
            latency_comp = round(max(0.0, min(100.0, (1.0 - min(cv, 1.5) / 1.5) * 100.0)), 1)
        else:
            latency_comp = 90.0 if durs else 100.0

        retry_traces = 0
        for t in agent_traces:
            counts = Counter(s.name for s in t.spans)
            if any(c >= 3 for c in counts.values()):
                retry_traces += 1
        retry_comp = round(max(0.0, (1.0 - retry_traces / n) * 100.0), 1)

        components = {
            "failure_rate": failure_comp,
            "tool_reliability": tool_comp,
            "latency_stability": latency_comp,
            "retry_discipline": retry_comp,
            "regression_health": round(reg_score_global, 1) if reg_score_global is not None else 100.0,
            "evaluation_quality": round(eval_score_global, 1) if eval_score_global is not None else 100.0,
        }

        weighted = sum(components[k] * COMPONENT_WEIGHTS[k] for k in COMPONENT_WEIGHTS)
        overall = round(weighted, 1)

        neg_factors: list[str] = []
        recommendations: list[str] = []
        if failure_comp < 85:
            neg_factors.append(f"Elevated failure rate ({failed}/{n} failed traces)")
            recommendations.append("Convert failing traces into Regression Lab assertions.")
        if tool_comp < 85:
            neg_factors.append(f"Tool errors observed ({failed_tools}/{len(tool_spans)} tool spans)")
            recommendations.append("Validate tool schemas and add bounded fallback handling.")
        if retry_comp < 90:
            neg_factors.append(f"Retry loops detected in {retry_traces} trace(s)")
            recommendations.append("Cap retry limits and add exponential backoff.")
        if latency_comp < 70:
            neg_factors.append("High latency variance across runs")
            recommendations.append("Compare slowest vs fastest runs in Trace Diff.")

        agents_out.append(
            {
                "agent_name": agent_name,
                "score": overall,
                "grade": "A" if overall >= 90 else "B" if overall >= 75 else "C" if overall >= 60 else "D",
                "trace_count": n,
                "failure_count": failed,
                "components": components,
                "negative_factors": neg_factors,
                "recommendations": recommendations or ["Reliability metrics are healthy within current sample."],
                "versions": sorted({t.agent_version for t in agent_traces if t.agent_version}),
            }
        )

    return {
        "scoring_version": SCORING_VERSION,
        "weights": COMPONENT_WEIGHTS,
        "formula_note": (
            "Weighted average (0-100) across failure_rate, tool_reliability, latency_stability, "
            "retry_discipline, regression_health, and evaluation_quality derived strictly from stored records."
        ),
        "agents": sorted(agents_out, key=lambda a: a["score"]),
    }
