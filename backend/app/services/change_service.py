from __future__ import annotations

import statistics
from datetime import UTC, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.entities import ReleaseChange, Trace


def correlate_change(
    db: Session,
    change: ReleaseChange,
    window_hours: int = 24,
) -> dict[str, Any]:
    occurred = change.occurred_at if change.occurred_at.tzinfo else change.occurred_at.replace(tzinfo=UTC)
    start_before = occurred - timedelta(hours=window_hours)
    end_after = occurred + timedelta(hours=window_hours)

    stmt = select(Trace).where(
        Trace.workspace_id == change.workspace_id,
        Trace.project_id == change.project_id,
        Trace.start_time >= start_before,
        Trace.start_time <= end_after,
    )
    if change.agent_name:
        stmt = stmt.where((Trace.agent_name == change.agent_name) | (Trace.name == change.agent_name))
    traces = db.execute(stmt.order_by(Trace.start_time.asc())).scalars().all()

    before = [
        t for t in traces
        if (t.start_time if t.start_time.tzinfo else t.start_time.replace(tzinfo=UTC)) < occurred
    ]
    after = [
        t for t in traces
        if (t.start_time if t.start_time.tzinfo else t.start_time.replace(tzinfo=UTC)) >= occurred
    ]

    def _stats(items: list[Trace]) -> dict[str, Any]:
        if not items:
            return {"count": 0, "failure_rate_pct": None, "avg_latency_ms": None}
        fails = sum(1 for t in items if t.status in {"error", "timeout"})
        durs = [float(t.duration_ms) for t in items if t.duration_ms is not None]
        return {
            "count": len(items),
            "failure_rate_pct": round((fails / len(items)) * 100.0, 1),
            "avg_latency_ms": round(statistics.mean(durs), 2) if durs else None,
        }

    sb = _stats(before)
    sa = _stats(after)
    fail_delta = (
        round(sa["failure_rate_pct"] - sb["failure_rate_pct"], 1)
        if sb["failure_rate_pct"] is not None and sa["failure_rate_pct"] is not None
        else None
    )
    lat_delta = (
        round(sa["avg_latency_ms"] - sb["avg_latency_ms"], 2)
        if sb["avg_latency_ms"] is not None and sa["avg_latency_ms"] is not None
        else None
    )

    confidence = "low"
    if len(before) >= 5 and len(after) >= 5:
        confidence = "medium"
    if len(before) >= 15 and len(after) >= 15:
        confidence = "high"

    return {
        "change_id": change.id,
        "title": change.title,
        "change_type": change.change_type,
        "version_ref": change.version_ref,
        "occurred_at": occurred.isoformat(),
        "window_hours": window_hours,
        "before": sb,
        "after": sa,
        "failure_rate_delta_pct": fail_delta,
        "latency_delta_ms": lat_delta,
        "correlation_confidence": confidence,
        "disclaimer": (
            "Temporal correlation only — does not prove causal attribution. "
            "Verify against trace diffs and span evidence."
        ),
    }
