"""Persistent Background Job Table & Worker.

Supports SQLite local fallback and PostgreSQL `FOR UPDATE SKIP LOCKED` + `NOTIFY`
for multi-worker deployments without requiring Redis/Kafka.
"""
from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from app.models.entities import BackgroundJob, Trace, Workspace
from app.services.family_service import rebuild_failure_families


def enqueue_job(
    db: Session,
    job_type: str,
    payload: dict[str, Any],
    *,
    workspace_id: str | None = None,
) -> BackgroundJob:
    job = BackgroundJob(
        workspace_id=workspace_id,
        job_type=job_type,
        payload_json=payload,
        status="queued",
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    # PostgreSQL LISTEN/NOTIFY wake-up for multi-worker setups (no-op on SQLite)
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        try:
            db.execute(text("SELECT pg_notify('failtape_jobs', :jid)"), {"jid": job.id})
            db.commit()
        except Exception:  # noqa: BLE001
            db.rollback()
    return job


def run_retention_cleanup(db: Session, workspace_id: str) -> dict[str, Any]:
    ws = db.get(Workspace, workspace_id)
    if not ws:
        return {"deleted_traces": 0, "retention_days": 0}
    days = max(1, int(ws.retention_days or 90))
    cutoff = datetime.now(UTC) - timedelta(days=days)
    res = db.execute(
        delete(Trace).where(Trace.workspace_id == workspace_id, Trace.start_time < cutoff)
    )
    db.commit()
    return {"deleted_traces": int(res.rowcount or 0), "retention_days": days, "cutoff": cutoff.isoformat()}


def _execute_job(db: Session, job: BackgroundJob) -> dict[str, Any]:
    if job.job_type == "rebuild_failure_families" and job.workspace_id:
        fams = rebuild_failure_families(
            db, job.workspace_id, project_id=job.payload_json.get("project_id")
        )
        return {"family_count": len(fams)}
    if job.job_type == "retention_cleanup" and job.workspace_id:
        return run_retention_cleanup(db, job.workspace_id)
    return {"status": "noop", "job_type": job.job_type}


def process_pending_jobs(db: Session, *, limit: int = 10, workspace_id: str | None = None) -> list[dict[str, Any]]:
    bind = db.get_bind()
    is_pg = bind is not None and bind.dialect.name == "postgresql"

    stmt = select(BackgroundJob).where(BackgroundJob.status == "queued")
    if workspace_id:
        stmt = stmt.where(BackgroundJob.workspace_id == workspace_id)
    stmt = stmt.order_by(BackgroundJob.run_at.asc()).limit(limit)
    if is_pg:
        stmt = stmt.with_for_update(skip_locked=True)

    jobs = db.execute(stmt).scalars().all()
    results: list[dict[str, Any]] = []
    for job in jobs:
        job.status = "running"
        job.attempts += 1
        job.locked_at = datetime.now(UTC)
        db.commit()
        try:
            res = _execute_job(db, job)
            job.status = "succeeded"
            job.result_json = res
            job.error_message = None
        except Exception as exc:  # noqa: BLE001
            job.status = "failed"
            job.error_message = f"{type(exc).__name__}: {exc}"
            res = {"error": job.error_message}
        job.finished_at = datetime.now(UTC)
        db.commit()
        results.append({"id": job.id, "job_type": job.job_type, "status": job.status, "result": res})
    return results
