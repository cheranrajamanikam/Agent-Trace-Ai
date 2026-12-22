from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import AuthContext, require_permission
from app.core.secret_shield import scan_trace
from app.database.session import get_db
from app.models.entities import (
    BackgroundJob,
    FailureFamily,
    Project,
    RegressionTest,
    ReviewItem,
    ToolContract,
    Trace,
)
from app.services.contract_service import validate_trace_against_contracts
from app.services.cost_service import compute_cost_lens
from app.services.family_service import rebuild_failure_families
from app.services.job_worker import enqueue_job, process_pending_jobs, run_retention_cleanup
from app.services.regression_service import build_expectations_from_trace

router = APIRouter(prefix="/api/v1/failtape", tags=["failtape"])


class ReviewCreateRequest(BaseModel):
    trace_id: str
    tape_id: str | None = None
    label: str = Field(default="bug", pattern="^(unreviewed|bug|flaky_tool|prompt_issue|expected|ignored)$")
    notes: str | None = None


class ReviewUpdateRequest(BaseModel):
    label: str | None = Field(default=None, pattern="^(unreviewed|bug|flaky_tool|prompt_issue|expected|ignored)$")
    status: str | None = Field(default=None, pattern="^(open|triaged|converted|dismissed)$")
    notes: str | None = None


class ToolContractCreateRequest(BaseModel):
    project_id: str
    tool_name: str = Field(min_length=1, max_length=120)
    input_schema: dict[str, Any] = Field(default_factory=dict)
    output_schema: dict[str, Any] = Field(default_factory=dict)


class RetentionUpdateRequest(BaseModel):
    retention_days: int = Field(ge=1, le=3650)


# --- Cost Lens ---
@router.get("/cost-lens")
def get_cost_lens(
    project_id: str | None = Query(default=None),
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return compute_cost_lens(db, auth.workspace.id, project_id=project_id)


# --- Failure Families ---
@router.get("/families")
def list_failure_families(
    project_id: str | None = Query(default=None),
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = select(FailureFamily).where(FailureFamily.workspace_id == auth.workspace.id)
    if project_id:
        stmt = stmt.where(FailureFamily.project_id == project_id)
    rows = db.execute(stmt.order_by(FailureFamily.occurrence_count.desc())).scalars().all()
    return [
        {
            "id": r.id,
            "fingerprint": r.fingerprint,
            "title": r.title,
            "error_type": r.error_type,
            "tool_name": r.tool_name,
            "sample_message": r.sample_message,
            "sample_trace_id": r.sample_trace_id,
            "occurrence_count": r.occurrence_count,
            "status": r.status,
            "first_seen_at": r.first_seen_at.isoformat(),
            "last_seen_at": r.last_seen_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/families/rebuild")
def rebuild_families_endpoint(
    project_id: str | None = Query(default=None),
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    rows = rebuild_failure_families(db, auth.workspace.id, project_id=project_id)
    return {
        "rebuilt": len(rows),
        "families": [
            {
                "id": r.id,
                "fingerprint": r.fingerprint,
                "title": r.title,
                "error_type": r.error_type,
                "tool_name": r.tool_name,
                "sample_message": r.sample_message,
                "sample_trace_id": r.sample_trace_id,
                "occurrence_count": r.occurrence_count,
                "status": r.status,
                "first_seen_at": r.first_seen_at.isoformat(),
                "last_seen_at": r.last_seen_at.isoformat(),
            }
            for r in rows
        ],
    }


# --- Review Queue ---
@router.get("/reviews")
def list_reviews(
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = (
        db.execute(
            select(ReviewItem)
            .where(ReviewItem.workspace_id == auth.workspace.id)
            .order_by(ReviewItem.updated_at.desc())
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": r.id,
            "project_id": r.project_id,
            "trace_id": r.trace_id,
            "tape_id": r.tape_id,
            "regression_test_id": r.regression_test_id,
            "label": r.label,
            "status": r.status,
            "notes": r.notes,
            "reviewer_email": r.reviewer_email,
            "created_at": r.created_at.isoformat(),
            "updated_at": r.updated_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/reviews", status_code=status.HTTP_201_CREATED)
def create_review(
    payload: ReviewCreateRequest,
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    trace = db.execute(
        select(Trace).where(Trace.id == payload.trace_id, Trace.workspace_id == auth.workspace.id)
    ).scalar_one_or_none()
    if not trace:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trace not found.")
    item = ReviewItem(
        workspace_id=auth.workspace.id,
        project_id=trace.project_id,
        trace_id=trace.id,
        tape_id=payload.tape_id,
        label=payload.label,
        status="open" if payload.label == "unreviewed" else "triaged",
        notes=payload.notes,
        reviewer_email=auth.user.email,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return {
        "id": item.id,
        "trace_id": item.trace_id,
        "label": item.label,
        "status": item.status,
        "notes": item.notes,
        "reviewer_email": item.reviewer_email,
        "created_at": item.created_at.isoformat(),
    }


@router.patch("/reviews/{review_id}")
def update_review(
    review_id: str,
    payload: ReviewUpdateRequest,
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    item = db.execute(
        select(ReviewItem).where(
            ReviewItem.id == review_id, ReviewItem.workspace_id == auth.workspace.id
        )
    ).scalar_one_or_none()
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Review item not found.")
    if payload.label is not None:
        item.label = payload.label
    if payload.status is not None:
        item.status = payload.status
    if payload.notes is not None:
        item.notes = payload.notes
    item.reviewer_email = auth.user.email
    db.commit()
    db.refresh(item)
    return {"id": item.id, "label": item.label, "status": item.status, "notes": item.notes}


@router.post("/reviews/{review_id}/to-test", status_code=status.HTTP_201_CREATED)
def convert_review_to_regression_test(
    review_id: str,
    auth: AuthContext = Depends(require_permission("regressions:execute")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    item = db.execute(
        select(ReviewItem).where(
            ReviewItem.id == review_id, ReviewItem.workspace_id == auth.workspace.id
        )
    ).scalar_one_or_none()
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Review item not found.")
    trace = db.execute(
        select(Trace).options(selectinload(Trace.spans)).where(Trace.id == item.trace_id)
    ).scalar_one_or_none()
    if not trace:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trace not found.")

    expectations = build_expectations_from_trace(trace)
    test = RegressionTest(
        workspace_id=auth.workspace.id,
        project_id=trace.project_id,
        source_trace_id=trace.id,
        name=f"Review [{item.label}]: {trace.name}",
        description=item.notes or "Converted from FailTape Review Queue.",
        target_trace_name=trace.name,
        expectations_json=expectations.model_dump(),
        is_active=True,
    )
    db.add(test)
    db.flush()
    item.regression_test_id = test.id
    item.status = "converted"
    db.commit()
    return {"review_id": item.id, "regression_test_id": test.id, "status": item.status}


# --- Tool Contracts ---
@router.get("/contracts")
def list_contracts(
    project_id: str | None = Query(default=None),
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = select(ToolContract).where(ToolContract.workspace_id == auth.workspace.id)
    if project_id:
        stmt = stmt.where(ToolContract.project_id == project_id)
    rows = db.execute(stmt.order_by(ToolContract.tool_name.asc())).scalars().all()
    return [
        {
            "id": r.id,
            "project_id": r.project_id,
            "tool_name": r.tool_name,
            "input_schema": r.input_schema_json,
            "output_schema": r.output_schema_json,
            "violation_count": r.violation_count,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/contracts", status_code=status.HTTP_201_CREATED)
def upsert_contract(
    payload: ToolContractCreateRequest,
    auth: AuthContext = Depends(require_permission("projects:manage")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    proj = db.execute(
        select(Project).where(
            Project.id == payload.project_id, Project.workspace_id == auth.workspace.id
        )
    ).scalar_one_or_none()
    if not proj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    existing = db.execute(
        select(ToolContract).where(
            ToolContract.project_id == proj.id, ToolContract.tool_name == payload.tool_name.strip()
        )
    ).scalar_one_or_none()
    if existing:
        existing.input_schema_json = payload.input_schema
        existing.output_schema_json = payload.output_schema
        db.commit()
        db.refresh(existing)
        row = existing
    else:
        row = ToolContract(
            workspace_id=auth.workspace.id,
            project_id=proj.id,
            tool_name=payload.tool_name.strip(),
            input_schema_json=payload.input_schema,
            output_schema_json=payload.output_schema,
        )
        db.add(row)
        db.commit()
        db.refresh(row)
    return {
        "id": row.id,
        "project_id": row.project_id,
        "tool_name": row.tool_name,
        "input_schema": row.input_schema_json,
        "output_schema": row.output_schema_json,
        "violation_count": row.violation_count,
    }


@router.delete("/contracts/{contract_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_contract(
    contract_id: str,
    auth: AuthContext = Depends(require_permission("projects:manage")),
    db: Session = Depends(get_db),
) -> Response:
    row = db.execute(
        select(ToolContract).where(
            ToolContract.id == contract_id, ToolContract.workspace_id == auth.workspace.id
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Contract not found.")
    db.delete(row)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/contracts/validate/{trace_id}")
def validate_contract_on_trace(
    trace_id: str,
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    trace = db.execute(
        select(Trace)
        .options(selectinload(Trace.spans))
        .where(Trace.id == trace_id, Trace.workspace_id == auth.workspace.id)
    ).scalar_one_or_none()
    if not trace:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trace not found.")
    return validate_trace_against_contracts(db, trace)


# --- Secret Shield ---
@router.get("/shield")
def scan_workspace_shield(
    limit: int = Query(default=40, ge=1, le=200),
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    traces = (
        db.execute(
            select(Trace)
            .options(selectinload(Trace.spans))
            .where(Trace.workspace_id == auth.workspace.id)
            .order_by(Trace.start_time.desc())
            .limit(limit)
        )
        .scalars()
        .all()
    )
    results = [scan_trace(t, t.spans) for t in traces]
    flagged = [r for r in results if r["finding_count"] > 0]
    return {
        "scanned_traces": len(results),
        "flagged_traces": len(flagged),
        "total_secret_leaks": sum(r["secret_leaks"] for r in flagged),
        "total_prompt_injections": sum(r["prompt_injections"] for r in flagged),
        "results": flagged,
    }


@router.get("/shield/{trace_id}")
def scan_single_trace_shield(
    trace_id: str,
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    trace = db.execute(
        select(Trace)
        .options(selectinload(Trace.spans))
        .where(Trace.id == trace_id, Trace.workspace_id == auth.workspace.id)
    ).scalar_one_or_none()
    if not trace:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trace not found.")
    return scan_trace(trace, trace.spans)


# --- Background Jobs & Retention ---
@router.get("/jobs")
def list_jobs(
    auth: AuthContext = Depends(require_permission("settings:manage")),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = (
        db.execute(
            select(BackgroundJob)
            .where(BackgroundJob.workspace_id == auth.workspace.id)
            .order_by(BackgroundJob.created_at.desc())
            .limit(50)
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": j.id,
            "job_type": j.job_type,
            "status": j.status,
            "attempts": j.attempts,
            "result": j.result_json,
            "error_message": j.error_message,
            "created_at": j.created_at.isoformat(),
            "finished_at": j.finished_at.isoformat() if j.finished_at else None,
        }
        for j in rows
    ]


@router.post("/jobs/run-pending")
def run_jobs_endpoint(
    auth: AuthContext = Depends(require_permission("settings:manage")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    processed = process_pending_jobs(db, limit=20, workspace_id=auth.workspace.id)
    return {"processed": len(processed), "results": processed}


@router.get("/retention")
def get_retention(auth: AuthContext = Depends(require_permission("traces:read"))) -> dict[str, int]:
    return {"retention_days": int(auth.workspace.retention_days or 90)}


@router.patch("/retention")
def update_retention(
    payload: RetentionUpdateRequest,
    auth: AuthContext = Depends(require_permission("settings:manage")),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    auth.workspace.retention_days = payload.retention_days
    db.commit()
    return {"retention_days": auth.workspace.retention_days}


@router.post("/retention/run")
def run_retention_now(
    auth: AuthContext = Depends(require_permission("settings:manage")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    job = enqueue_job(db, "retention_cleanup", {}, workspace_id=auth.workspace.id)
    res = run_retention_cleanup(db, auth.workspace.id)
    job.status = "succeeded"
    job.result_json = res
    db.commit()
    return {"job_id": job.id, **res}
