"""Failure Families: deterministic error fingerprinting and clustering."""
from __future__ import annotations

import hashlib
import re
from datetime import UTC

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.entities import FailureFamily, Trace

_NORM_PATTERNS = [
    (re.compile(r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b", re.I), "<uuid>"),
    (re.compile(r"\b\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?\b"), "<timestamp>"),
    (re.compile(r"\b\d+(?:\.\d+)?\b"), "<num>"),
]


def _normalize_message(msg: str | None) -> str:
    if not msg:
        return ""
    cleaned = msg.strip().lower()[:240]
    for pat, token in _NORM_PATTERNS:
        cleaned = pat.sub(token, cleaned)
    return re.sub(r"\s+", " ", cleaned)


def fingerprint_failure(error_type: str, tool_name: str | None, message: str | None) -> str:
    raw = f"{error_type.strip().lower()}|{(tool_name or '').strip().lower()}|{_normalize_message(message)}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]


def rebuild_failure_families(
    db: Session,
    workspace_id: str,
    *,
    project_id: str | None = None,
) -> list[FailureFamily]:
    stmt = (
        select(Trace)
        .options(selectinload(Trace.spans))
        .where(Trace.workspace_id == workspace_id, Trace.status.in_(["error", "timeout"]))
    )
    if project_id:
        stmt = stmt.where(Trace.project_id == project_id)
    traces = db.execute(stmt.order_by(Trace.start_time.asc())).scalars().all()

    clusters: dict[str, dict] = {}
    for t in traces:
        failing_tool = None
        err_type = t.error_type or ("TimeoutError" if t.status == "timeout" else "ExecutionError")
        err_msg = t.error_message
        for s in t.spans or []:
            if s.status in {"error", "timeout"}:
                failing_tool = s.tool_name or (s.name if s.span_type == "tool" else failing_tool)
                if s.error_type and not t.error_type:
                    err_type = s.error_type
                if s.error_message and not err_msg:
                    err_msg = s.error_message
                if failing_tool:
                    break

        fp = fingerprint_failure(err_type, failing_tool, err_msg)
        ts = t.start_time if t.start_time.tzinfo else t.start_time.replace(tzinfo=UTC)
        if fp not in clusters:
            title = f"{err_type} in {failing_tool}" if failing_tool else f"{err_type}: {(err_msg or t.name)[:60]}"
            clusters[fp] = {
                "fingerprint": fp,
                "project_id": t.project_id,
                "title": title[:200],
                "error_type": err_type[:160],
                "tool_name": failing_tool[:120] if failing_tool else None,
                "sample_message": (err_msg or "")[:500] or None,
                "sample_trace_id": t.id,
                "occurrence_count": 0,
                "first_seen_at": ts,
                "last_seen_at": ts,
            }
        c = clusters[fp]
        c["occurrence_count"] += 1
        c["sample_trace_id"] = t.id
        if ts < c["first_seen_at"]:
            c["first_seen_at"] = ts
        if ts > c["last_seen_at"]:
            c["last_seen_at"] = ts

    existing = {
        row.fingerprint: row
        for row in db.execute(select(FailureFamily).where(FailureFamily.workspace_id == workspace_id))
        .scalars()
        .all()
    }

    saved: list[FailureFamily] = []
    for fp, data in clusters.items():
        if fp in existing:
            row = existing[fp]
            row.title = data["title"]
            row.occurrence_count = data["occurrence_count"]
            row.sample_trace_id = data["sample_trace_id"]
            row.sample_message = data["sample_message"]
            row.first_seen_at = data["first_seen_at"]
            row.last_seen_at = data["last_seen_at"]
            saved.append(row)
        else:
            row = FailureFamily(workspace_id=workspace_id, **data)
            db.add(row)
            saved.append(row)

    db.commit()
    for row in saved:
        db.refresh(row)
    return sorted(saved, key=lambda r: (r.occurrence_count, r.last_seen_at), reverse=True)
