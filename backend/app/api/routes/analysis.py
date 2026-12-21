from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.analysis.ai_provider import get_ai_provider
from app.analysis.deterministic import analyze_trace_deterministically
from app.api.deps import AuthContext, get_auth_context
from app.database.session import get_db
from app.models.entities import Project, ReplayRecord, Trace
from app.schemas.schemas import (
    ReplayRecordResponse,
    ReplayRequest,
    TraceAnalysisRequest,
    TraceAnalysisResponse,
    TraceDiffRequest,
    TraceDiffResponse,
)
from app.services.diff_service import compare_traces
from app.services.replay_service import execute_replay

router = APIRouter(prefix="/api/v1/traces", tags=["analysis", "replay", "diff"])


def _get_trace_with_spans(db: Session, workspace_id: str, trace_id: str) -> Trace:
    trace = db.execute(
        select(Trace)
        .options(selectinload(Trace.spans), selectinload(Trace.project))
        .where(Trace.id == trace_id, Trace.workspace_id == workspace_id)
    ).scalar_one_or_none()
    if not trace:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trace not found.")
    return trace


@router.get("/{trace_id}/analyze", response_model=TraceAnalysisResponse)
async def analyze_trace_get(
    trace_id: str,
    use_ai: bool = Query(default=False),
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> TraceAnalysisResponse:
    trace = _get_trace_with_spans(db, auth.workspace.id, trace_id)
    spans = sorted(trace.spans or [], key=lambda s: s.start_time)
    findings = analyze_trace_deterministically(trace, spans)
    ai_result = None
    if use_ai:
        provider = get_ai_provider()
        ai_result = await provider.analyze_trace(trace, spans, findings)
    return TraceAnalysisResponse(
        trace_id=trace.id,
        trace_name=trace.name,
        trace_status=trace.status,
        finding_count=len(findings),
        findings=findings,
        ai_analysis=ai_result,
        analyzed_at=datetime.now(UTC),
    )


@router.post("/{trace_id}/analyze", response_model=TraceAnalysisResponse)
async def analyze_trace_post(
    trace_id: str,
    payload: TraceAnalysisRequest,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> TraceAnalysisResponse:
    trace = _get_trace_with_spans(db, auth.workspace.id, trace_id)
    spans = sorted(trace.spans or [], key=lambda s: s.start_time)
    findings = analyze_trace_deterministically(trace, spans)
    ai_result = None
    if payload.use_ai:
        provider = get_ai_provider()
        ai_result = await provider.analyze_trace(trace, spans, findings)
    return TraceAnalysisResponse(
        trace_id=trace.id,
        trace_name=trace.name,
        trace_status=trace.status,
        finding_count=len(findings),
        findings=findings,
        ai_analysis=ai_result,
        analyzed_at=datetime.now(UTC),
    )


@router.post("/diff", response_model=TraceDiffResponse)
def diff_traces_endpoint(
    payload: TraceDiffRequest,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> TraceDiffResponse:
    trace_a = _get_trace_with_spans(db, auth.workspace.id, payload.trace_a_id)
    trace_b = _get_trace_with_spans(db, auth.workspace.id, payload.trace_b_id)
    return compare_traces(trace_a, trace_b)


@router.post("/{trace_id}/replay", response_model=ReplayRecordResponse, status_code=status.HTTP_201_CREATED)
def replay_trace_endpoint(
    trace_id: str,
    payload: ReplayRequest,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> ReplayRecordResponse:
    trace = _get_trace_with_spans(db, auth.workspace.id, trace_id)
    project = db.get(Project, trace.project_id)
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    record = execute_replay(db, project, trace, payload)
    return ReplayRecordResponse.model_validate(record)


@router.get("/{trace_id}/replays", response_model=list[ReplayRecordResponse])
def list_trace_replays(
    trace_id: str,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> list[ReplayRecordResponse]:
    _get_trace_with_spans(db, auth.workspace.id, trace_id)
    records = (
        db.execute(
            select(ReplayRecord)
            .where(
                ReplayRecord.source_trace_id == trace_id,
                ReplayRecord.workspace_id == auth.workspace.id,
            )
            .order_by(ReplayRecord.created_at.desc())
        )
        .scalars()
        .all()
    )
    return [ReplayRecordResponse.model_validate(r) for r in records]
