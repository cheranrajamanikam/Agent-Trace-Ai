from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import AuthContext, require_permission
from app.database.session import get_db
from app.models.entities import Prediction, Project, ReleaseChange, RemediationWorkflow, Trace
from app.services.agent_map_service import build_agent_dependency_map
from app.services.audit_service import record_audit
from app.services.change_service import correlate_change
from app.services.copilot_service import answer_copilot_question
from app.services.prediction_service import generate_predictions, run_what_if_simulation
from app.services.reliability_service import compute_reliability_index
from app.services.remediation_service import approve_remediation, create_remediation_workflow

router = APIRouter(prefix="/api/v1/intelligence", tags=["intelligence"])


class PredictRequest(BaseModel):
    project_id: str | None = None
    horizon_hours: int = Field(default=24, ge=1, le=720)


class WhatIfRequest(BaseModel):
    project_id: str | None = None
    traffic_multiplier: float = Field(default=1.4, ge=0.1, le=20.0)
    target_model: str | None = None
    tool_calls_delta: int = Field(default=0, ge=-10, le=20)
    max_retries: int = Field(default=3, ge=0, le=10)


class ChangeCreateRequest(BaseModel):
    project_id: str
    agent_name: str | None = None
    change_type: str = Field(default="release", max_length=48)
    title: str = Field(min_length=2, max_length=200)
    version_ref: str | None = Field(default=None, max_length=80)
    description: str | None = None
    occurred_at: datetime | None = None


class CopilotRequest(BaseModel):
    question: str = Field(min_length=2, max_length=1500)
    trace_id: str | None = None
    project_id: str | None = None


class RemediationCreateRequest(BaseModel):
    trace_id: str


class RemediationApproveRequest(BaseModel):
    decision: str = Field(pattern="^(approve|reject)$")


@router.get("/reliability-index")
def get_reliability_index(
    project_id: str | None = Query(default=None),
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return compute_reliability_index(db, auth.workspace.id, project_id=project_id)


@router.get("/agent-map")
def get_agent_map(
    project_id: str | None = Query(default=None),
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return build_agent_dependency_map(db, auth.workspace.id, project_id=project_id)


@router.get("/predictions")
def list_predictions(
    project_id: str | None = Query(default=None),
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = select(Prediction).where(Prediction.workspace_id == auth.workspace.id)
    if project_id:
        stmt = stmt.where(Prediction.project_id == project_id)
    rows = db.execute(stmt.order_by(Prediction.created_at.desc()).limit(24)).scalars().all()
    return [
        {
            "id": p.id,
            "metric": p.metric,
            "horizon_hours": p.horizon_hours,
            "method": p.method,
            "status": p.status,
            "baseline_value": p.baseline_value,
            "forecast_value": p.forecast_value,
            "lower_bound": p.lower_bound,
            "upper_bound": p.upper_bound,
            "backtest_mae": p.backtest_mae,
            "sample_count": p.sample_count,
            "anomaly_detected": p.anomaly_detected,
            "risk_level": p.risk_level,
            "details_json": p.details_json,
            "recommended_action": p.recommended_action,
            "created_at": p.created_at.isoformat(),
        }
        for p in rows
    ]


@router.post("/predictions/generate", status_code=status.HTTP_201_CREATED)
def trigger_predictions(
    payload: PredictRequest,
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    preds = generate_predictions(
        db, auth.workspace.id, project_id=payload.project_id, horizon_hours=payload.horizon_hours
    )
    return [
        {
            "id": p.id,
            "metric": p.metric,
            "horizon_hours": p.horizon_hours,
            "method": p.method,
            "status": p.status,
            "baseline_value": p.baseline_value,
            "forecast_value": p.forecast_value,
            "lower_bound": p.lower_bound,
            "upper_bound": p.upper_bound,
            "backtest_mae": p.backtest_mae,
            "sample_count": p.sample_count,
            "anomaly_detected": p.anomaly_detected,
            "risk_level": p.risk_level,
            "details_json": p.details_json,
            "recommended_action": p.recommended_action,
            "created_at": p.created_at.isoformat(),
        }
        for p in preds
    ]


@router.post("/what-if")
def what_if_endpoint(
    payload: WhatIfRequest,
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return run_what_if_simulation(
        db,
        auth.workspace.id,
        project_id=payload.project_id,
        traffic_multiplier=payload.traffic_multiplier,
        target_model=payload.target_model,
        tool_calls_delta=payload.tool_calls_delta,
        max_retries=payload.max_retries,
    )


@router.get("/changes")
def list_changes(
    project_id: str | None = Query(default=None),
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = select(ReleaseChange).where(ReleaseChange.workspace_id == auth.workspace.id)
    if project_id:
        stmt = stmt.where(ReleaseChange.project_id == project_id)
    rows = db.execute(stmt.order_by(ReleaseChange.occurred_at.desc()).limit(50)).scalars().all()
    return [
        {
            "id": c.id,
            "project_id": c.project_id,
            "agent_name": c.agent_name,
            "change_type": c.change_type,
            "title": c.title,
            "version_ref": c.version_ref,
            "description": c.description,
            "occurred_at": c.occurred_at.isoformat(),
            "correlation": correlate_change(db, c, window_hours=48),
        }
        for c in rows
    ]


@router.post("/changes", status_code=status.HTTP_201_CREATED)
def create_change(
    payload: ChangeCreateRequest,
    auth: AuthContext = Depends(require_permission("traces:write")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    proj = db.execute(
        select(Project).where(Project.id == payload.project_id, Project.workspace_id == auth.workspace.id)
    ).scalar_one_or_none()
    if not proj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    change = ReleaseChange(
        workspace_id=auth.workspace.id,
        project_id=proj.id,
        agent_name=payload.agent_name,
        change_type=payload.change_type,
        title=payload.title.strip(),
        version_ref=payload.version_ref,
        description=payload.description,
        occurred_at=payload.occurred_at or datetime.now(UTC),
    )
    db.add(change)
    db.commit()
    db.refresh(change)
    return {
        "id": change.id,
        "project_id": change.project_id,
        "agent_name": change.agent_name,
        "change_type": change.change_type,
        "title": change.title,
        "version_ref": change.version_ref,
        "description": change.description,
        "occurred_at": change.occurred_at.isoformat(),
        "correlation": correlate_change(db, change, window_hours=48),
    }


@router.delete("/changes/{change_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_change(
    change_id: str,
    auth: AuthContext = Depends(require_permission("traces:write")),
    db: Session = Depends(get_db),
) -> Response:
    c = db.execute(
        select(ReleaseChange).where(
            ReleaseChange.id == change_id, ReleaseChange.workspace_id == auth.workspace.id
        )
    ).scalar_one_or_none()
    if not c:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Change not found.")
    db.delete(c)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/copilot")
async def copilot_endpoint(
    payload: CopilotRequest,
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return await answer_copilot_question(
        db,
        auth.workspace.id,
        payload.question,
        trace_id=payload.trace_id,
        project_id=payload.project_id,
    )


@router.get("/remediations")
def list_remediations(
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = (
        db.execute(
            select(RemediationWorkflow)
            .where(RemediationWorkflow.workspace_id == auth.workspace.id)
            .order_by(RemediationWorkflow.created_at.desc())
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": r.id,
            "trace_id": r.trace_id,
            "project_id": r.project_id,
            "regression_test_id": r.regression_test_id,
            "status": r.status,
            "title": r.title,
            "evidence_json": r.evidence_json,
            "correlated_changes_json": r.correlated_changes_json,
            "proposed_patch": r.proposed_patch,
            "verification_json": r.verification_json,
            "approved_by_email": r.approved_by_email,
            "approved_at": r.approved_at.isoformat() if r.approved_at else None,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/remediations", status_code=status.HTTP_201_CREATED)
def start_remediation(
    payload: RemediationCreateRequest,
    auth: AuthContext = Depends(require_permission("regressions:create")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    trace = db.execute(
        select(Trace)
        .options(selectinload(Trace.spans))
        .where(Trace.id == payload.trace_id, Trace.workspace_id == auth.workspace.id)
    ).scalar_one_or_none()
    if not trace:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trace not found.")
    wf = create_remediation_workflow(db, trace)
    record_audit(
        db,
        workspace_id=auth.workspace.id,
        actor_user_id=auth.user.id,
        actor_email=auth.user.email,
        action="remediation.created",
        resource_type="remediation",
        resource_id=wf.id,
        details={"trace_id": trace.id, "regression_test_id": wf.regression_test_id},
    )
    return {
        "id": wf.id,
        "trace_id": wf.trace_id,
        "project_id": wf.project_id,
        "regression_test_id": wf.regression_test_id,
        "status": wf.status,
        "title": wf.title,
        "evidence_json": wf.evidence_json,
        "correlated_changes_json": wf.correlated_changes_json,
        "proposed_patch": wf.proposed_patch,
        "verification_json": wf.verification_json,
        "approved_by_email": wf.approved_by_email,
        "approved_at": None,
        "created_at": wf.created_at.isoformat(),
    }


@router.post("/remediations/{wf_id}/decision")
def decide_remediation(
    wf_id: str,
    payload: RemediationApproveRequest,
    auth: AuthContext = Depends(require_permission("projects:manage")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    wf = db.execute(
        select(RemediationWorkflow).where(
            RemediationWorkflow.id == wf_id, RemediationWorkflow.workspace_id == auth.workspace.id
        )
    ).scalar_one_or_none()
    if not wf:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found.")
    wf = approve_remediation(db, wf, auth.user.email, payload.decision)
    record_audit(
        db,
        workspace_id=auth.workspace.id,
        actor_user_id=auth.user.id,
        actor_email=auth.user.email,
        action=f"remediation.{wf.status}",
        resource_type="remediation",
        resource_id=wf.id,
    )
    return {
        "id": wf.id,
        "status": wf.status,
        "approved_by_email": wf.approved_by_email,
        "approved_at": wf.approved_at.isoformat() if wf.approved_at else None,
    }
