from __future__ import annotations

import math
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Body, Depends, Header, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import AuthContext, get_auth_context, resolve_ingestion_project
from app.database.session import get_db
from app.models.entities import Trace
from app.schemas.schemas import (
    DashboardMetricsResponse,
    TraceDetailResponse,
    TraceIngestRequest,
    TraceIngestResponse,
    TraceListResponse,
)
from app.services.trace_service import (
    compute_dashboard_metrics,
    ingest_otlp_payload,
    ingest_trace,
    query_traces,
    serialize_trace_detail,
)

router = APIRouter(prefix="/api/v1", tags=["traces"])


@router.post(
    "/traces/ingest",
    response_model=TraceIngestResponse,
    status_code=status.HTTP_201_CREATED,
)
def ingest_trace_endpoint(
    payload: TraceIngestRequest,
    x_api_key: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
    x_workspace_id: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> TraceIngestResponse:
    project = resolve_ingestion_project(
        project_id=payload.project_id,
        x_api_key=x_api_key,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        db=db,
    )
    trace = ingest_trace(db, project, payload)
    return TraceIngestResponse(
        trace_id=trace.id,
        external_trace_id=trace.external_trace_id,
        status=trace.status,
        span_count=len(payload.spans),
        redacted=True,
    )


@router.post(
    "/traces/ingest/otlp",
    status_code=status.HTTP_201_CREATED,
)
def ingest_otlp_endpoint(
    payload: dict[str, Any] = Body(...),
    project_id: str | None = Query(default=None),
    x_api_key: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
    x_workspace_id: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Ingest standard OpenTelemetry OTLP/JSON `resourceSpans` payloads."""
    project = resolve_ingestion_project(
        project_id=project_id,
        x_api_key=x_api_key,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        db=db,
    )
    if "resourceSpans" not in payload or not isinstance(payload["resourceSpans"], list):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid OTLP/JSON payload: expected a 'resourceSpans' array.",
        )
    traces = ingest_otlp_payload(db, project, payload)
    return {
        "ingested_traces": len(traces),
        "trace_ids": [t.id for t in traces],
    }


@router.get("/dashboard/metrics", response_model=DashboardMetricsResponse)
def get_dashboard_metrics(
    project_id: str | None = Query(default=None),
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> DashboardMetricsResponse:
    return compute_dashboard_metrics(db, auth.workspace.id, project_id=project_id)


@router.get("/traces", response_model=TraceListResponse)
def list_traces(
    project_id: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    search: str | None = Query(default=None),
    model: str | None = Query(default=None),
    tool: str | None = Query(default=None),
    date_from: datetime | None = Query(default=None),
    date_to: datetime | None = Query(default=None),
    sort_by: str = Query(default="start_time", pattern="^(start_time|duration_ms)$"),
    sort_order: str = Query(default="desc", pattern="^(asc|desc)$"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> TraceListResponse:
    items, total = query_traces(
        db,
        auth.workspace.id,
        project_id=project_id,
        status=status_filter,
        search=search,
        model=model,
        tool=tool,
        date_from=date_from,
        date_to=date_to,
        sort_by=sort_by,
        sort_order=sort_order,
        page=page,
        page_size=page_size,
    )
    total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
    return TraceListResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )


@router.get("/traces/{trace_id}", response_model=TraceDetailResponse)
def get_trace_detail(
    trace_id: str,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> TraceDetailResponse:
    trace = db.execute(
        select(Trace)
        .options(selectinload(Trace.spans), selectinload(Trace.project))
        .where(Trace.id == trace_id, Trace.workspace_id == auth.workspace.id)
    ).scalar_one_or_none()
    if not trace:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trace not found.")
    return serialize_trace_detail(trace)


@router.delete("/traces/{trace_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_trace(
    trace_id: str,
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> Response:
    trace = db.execute(
        select(Trace).where(Trace.id == trace_id, Trace.workspace_id == auth.workspace.id)
    ).scalar_one_or_none()
    if not trace:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trace not found.")
    db.delete(trace)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
