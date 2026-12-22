"""Cost Lens: token and estimated USD cost attribution by run, model, agent, and project."""
from __future__ import annotations

from collections import defaultdict
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.entities import Project, Trace
from app.services.prediction_service import MODEL_COST_PER_1K_TOKENS


def compute_cost_lens(
    db: Session,
    workspace_id: str,
    *,
    project_id: str | None = None,
) -> dict[str, Any]:
    stmt = (
        select(Trace)
        .options(selectinload(Trace.spans))
        .where(Trace.workspace_id == workspace_id)
    )
    if project_id:
        stmt = stmt.where(Trace.project_id == project_id)
    traces = db.execute(stmt.order_by(Trace.start_time.desc())).scalars().all()

    projects = {
        p.id: p.name
        for p in db.execute(select(Project).where(Project.workspace_id == workspace_id)).scalars().all()
    }

    by_model: dict[str, dict[str, Any]] = defaultdict(lambda: {"runs": 0, "tokens": 0, "cost_usd": 0.0})
    by_project: dict[str, dict[str, Any]] = defaultdict(lambda: {"project_name": "", "runs": 0, "tokens": 0, "cost_usd": 0.0})
    by_agent: dict[str, dict[str, Any]] = defaultdict(lambda: {"runs": 0, "tokens": 0, "cost_usd": 0.0, "failures": 0})
    expensive_runs: list[dict[str, Any]] = []

    total_cost = 0.0
    total_tokens = 0
    for t in traces:
        tokens = int(t.total_tokens or 0)
        cost = float(t.estimated_cost_usd or 0.0)
        if cost == 0.0 and tokens > 0:
            rate = MODEL_COST_PER_1K_TOKENS.get((t.model_name or "").strip(), 0.00025)
            cost = (tokens / 1000.0) * rate

        total_tokens += tokens
        total_cost += cost

        model_key = t.model_name or "unspecified"
        by_model[model_key]["runs"] += 1
        by_model[model_key]["tokens"] += tokens
        by_model[model_key]["cost_usd"] += cost

        proj_name = projects.get(t.project_id, t.project_id)
        by_project[t.project_id]["project_name"] = proj_name
        by_project[t.project_id]["runs"] += 1
        by_project[t.project_id]["tokens"] += tokens
        by_project[t.project_id]["cost_usd"] += cost

        agent_key = t.agent_name or t.name
        by_agent[agent_key]["runs"] += 1
        by_agent[agent_key]["tokens"] += tokens
        by_agent[agent_key]["cost_usd"] += cost
        if t.status in {"error", "timeout"}:
            by_agent[agent_key]["failures"] += 1

        expensive_runs.append(
            {
                "trace_id": t.id,
                "name": t.name,
                "model_name": model_key,
                "project_name": proj_name,
                "status": t.status,
                "tokens": tokens,
                "cost_usd": round(cost, 6),
                "duration_ms": t.duration_ms,
                "start_time": t.start_time.isoformat(),
            }
        )

    expensive_runs.sort(key=lambda r: (r["cost_usd"], r["tokens"]), reverse=True)

    return {
        "total_runs": len(traces),
        "total_tokens": total_tokens,
        "total_cost_usd": round(total_cost, 6),
        "avg_cost_per_run_usd": round(total_cost / len(traces), 6) if traces else 0.0,
        "pricing_table_per_1k_tokens": MODEL_COST_PER_1K_TOKENS,
        "by_model": [
            {"model": k, "runs": v["runs"], "tokens": v["tokens"], "cost_usd": round(v["cost_usd"], 6)}
            for k, v in sorted(by_model.items(), key=lambda x: x[1]["cost_usd"], reverse=True)
        ],
        "by_project": [
            {
                "project_id": k,
                "project_name": v["project_name"],
                "runs": v["runs"],
                "tokens": v["tokens"],
                "cost_usd": round(v["cost_usd"], 6),
            }
            for k, v in sorted(by_project.items(), key=lambda x: x[1]["cost_usd"], reverse=True)
        ],
        "by_agent": [
            {
                "agent": k,
                "runs": v["runs"],
                "tokens": v["tokens"],
                "failures": v["failures"],
                "cost_usd": round(v["cost_usd"], 6),
            }
            for k, v in sorted(by_agent.items(), key=lambda x: x[1]["cost_usd"], reverse=True)
        ],
        "top_runs": expensive_runs[:15],
    }
