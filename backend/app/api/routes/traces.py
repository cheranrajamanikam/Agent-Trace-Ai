from __future__ import annotations

import math
from datetime import datetime
from typing import Any

from fastapi import (
    APIRouter,
    Body,
    Depends,
    Header,
    HTTPException,
    Query,
    Request,
    Response,
    status,
)
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import (
    AuthContext,
    get_auth_context,
    require_permission,
    resolve_ingestion_project,
)
from app.core.events import emit_domain_event
from app.database.session import get_db
from app.models.entities import Annotation, Trace, TraceTranslation
from app.schemas.schemas import (
    DashboardMetricsResponse,
    TraceDetailResponse,
    TraceIngestRequest,
    TraceIngestResponse,
    TraceListResponse,
)
from app.services.audit_service import record_audit
from app.services.trace_service import (
    compute_dashboard_metrics,
    ingest_otlp_payload,
    ingest_trace,
    query_traces,
    serialize_trace_detail,
)
from app.services.translation_service import translate_trace_payload

router = APIRouter(prefix="/api/v1", tags=["traces"])


class AnnotationCreateRequest(BaseModel):
    comment: str = Field(min_length=1, max_length=2000)
    span_id: str | None = None
    investigation_status: str = Field(default="open", max_length=32)


class AnnotationUpdateRequest(BaseModel):
    comment: str | None = Field(default=None, min_length=1, max_length=2000)
    investigation_status: str | None = Field(default=None, max_length=32)


class TranslateRequest(BaseModel):
    target_language: str = Field(min_length=2, max_length=12)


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
    trace, deduped = ingest_trace(db, project, payload)
    return TraceIngestResponse(
        trace_id=trace.id,
        external_trace_id=trace.external_trace_id,
        status=trace.status,
        span_count=len(payload.spans),
        redacted=True,
        deduplicated=deduped,
    )


@router.post("/traces/ingest/batch", status_code=status.HTTP_201_CREATED)
def ingest_traces_batch(
    payload: list[TraceIngestRequest] = Body(..., max_length=100),
    x_api_key: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
    x_workspace_id: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not payload:
        return {"ingested": 0, "deduplicated": 0, "trace_ids": []}
    project = resolve_ingestion_project(
        project_id=payload[0].project_id,
        x_api_key=x_api_key,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        db=db,
    )
    ids: list[str] = []
    dedup_count = 0
    for item in payload:
        trace, deduped = ingest_trace(db, project, item)
        ids.append(trace.id)
        if deduped:
            dedup_count += 1
    return {"ingested": len(ids) - dedup_count, "deduplicated": dedup_count, "trace_ids": ids}


@router.post("/traces/ingest/otlp", status_code=status.HTTP_201_CREATED)
def ingest_otlp_endpoint(
    payload: dict[str, Any] = Body(...),
    project_id: str | None = Query(default=None),
    x_api_key: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
    x_workspace_id: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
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
    return {"ingested_traces": len(traces), "trace_ids": [t.id for t in traces]}


@router.post("/traces/ingest/otlp/protobuf", status_code=status.HTTP_201_CREATED)
async def ingest_otlp_protobuf_endpoint(
    request: Request,
    project_id: str | None = Query(default=None),
    x_api_key: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
    x_workspace_id: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    project = resolve_ingestion_project(
        project_id=project_id,
        x_api_key=x_api_key,
        authorization=authorization,
        x_workspace_id=x_workspace_id,
        db=db,
    )
    try:
        from google.protobuf.json_format import MessageToDict  # type: ignore[import-not-found]
        from opentelemetry.proto.collector.trace.v1.trace_service_pb2 import (  # type: ignore[import-not-found]
            ExportTraceServiceRequest,
        )
    except ImportError as exc:
        raise HTTPException(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            detail=(
                "OTLP protobuf ingestion requires `opentelemetry-proto` and `protobuf`. "
                "Install them or use POST /api/v1/traces/ingest/otlp (OTLP/JSON)."
            ),
        ) from exc

    raw = await request.body()
    if request.headers.get("content-encoding", "").lower() == "zstd":
        try:
            import zstandard as zstd  # type: ignore[import-not-found]

            raw = zstd.ZstdDecompressor().decompress(raw, max_output_size=10 * 1024 * 1024)
        except ImportError as exc:
            raise HTTPException(
                status_code=status.HTTP_501_NOT_IMPLEMENTED,
                detail="zstandard is not installed on this server.",
            ) from exc

    proto_msg = ExportTraceServiceRequest()
    try:
        proto_msg.ParseFromString(raw)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid OTLP protobuf payload: {type(exc).__name__}",
        ) from exc
    otlp_dict = MessageToDict(proto_msg, preserving_proto_field_name=False)
    traces = ingest_otlp_payload(db, project, otlp_dict)
    return {"ingested_traces": len(traces), "trace_ids": [t.id for t in traces]}


@router.get("/dashboard/metrics", response_model=DashboardMetricsResponse)
def get_dashboard_metrics(
    project_id: str | None = Query(default=None),
    auth: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> DashboardMetricsResponse:
    return compute_dashboard_metrics(db, auth.workspace.id, project_id=project_id)


@router.get("/traces/export")
def export_traces(
    project_id: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    auth: AuthContext = Depends(require_permission("traces:export")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    items, total = query_traces(
        db, auth.workspace.id, project_id=project_id, page=1, page_size=min(limit, 100)
    )
    record_audit(
        db,
        workspace_id=auth.workspace.id,
        actor_user_id=auth.user.id,
        actor_email=auth.user.email,
        action="traces.exported",
        resource_type="trace",
        details={"project_id": project_id, "exported_count": len(items)},
    )
    return {"total": total, "exported": len(items), "items": [i.model_dump(mode="json") for i in items]}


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
    auth: AuthContext = Depends(require_permission("traces:read")),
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
    auth: AuthContext = Depends(require_permission("traces:read")),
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
    auth: AuthContext = Depends(require_permission("traces:delete")),
    db: Session = Depends(get_db),
) -> Response:
    trace = db.execute(
        select(Trace).where(Trace.id == trace_id, Trace.workspace_id == auth.workspace.id)
    ).scalar_one_or_none()
    if not trace:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trace not found.")
    name = trace.name
    db.delete(trace)
    db.commit()
    record_audit(
        db,
        workspace_id=auth.workspace.id,
        actor_user_id=auth.user.id,
        actor_email=auth.user.email,
        action="trace.deleted",
        resource_type="trace",
        resource_id=trace_id,
        details={"name": name},
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Collaborative Annotations ---
@router.get("/traces/{trace_id}/annotations")
def list_annotations(
    trace_id: str,
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = (
        db.execute(
            select(Annotation)
            .where(Annotation.trace_id == trace_id, Annotation.workspace_id == auth.workspace.id)
            .order_by(Annotation.created_at.desc())
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": r.id,
            "trace_id": r.trace_id,
            "span_id": r.span_id,
            "author_name": r.author_name,
            "comment": r.comment,
            "investigation_status": r.investigation_status,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/traces/{trace_id}/annotations", status_code=status.HTTP_201_CREATED)
def create_annotation(
    trace_id: str,
    payload: AnnotationCreateRequest,
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    trace = db.execute(
        select(Trace).where(Trace.id == trace_id, Trace.workspace_id == auth.workspace.id)
    ).scalar_one_or_none()
    if not trace:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trace not found.")
    ann = Annotation(
        workspace_id=auth.workspace.id,
        trace_id=trace.id,
        span_id=payload.span_id,
        author_user_id=auth.user.id,
        author_name=auth.user.name,
        comment=payload.comment.strip(),
        investigation_status=payload.investigation_status,
    )
    db.add(ann)
    db.commit()
    db.refresh(ann)
    emit_domain_event(
        db,
        auth.workspace.id,
        "annotation.created",
        {"trace_id": trace.id, "annotation_id": ann.id, "author": auth.user.name},
        project_id=trace.project_id,
    )
    return {
        "id": ann.id,
        "trace_id": ann.trace_id,
        "span_id": ann.span_id,
        "author_name": ann.author_name,
        "comment": ann.comment,
        "investigation_status": ann.investigation_status,
        "created_at": ann.created_at.isoformat(),
    }


@router.patch("/traces/{trace_id}/annotations/{annotation_id}")
def update_annotation(
    trace_id: str,
    annotation_id: str,
    payload: AnnotationUpdateRequest,
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    ann = db.execute(
        select(Annotation).where(
            Annotation.id == annotation_id,
            Annotation.trace_id == trace_id,
            Annotation.workspace_id == auth.workspace.id,
        )
    ).scalar_one_or_none()
    if not ann:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Annotation not found.")
    if payload.comment is not None:
        ann.comment = payload.comment.strip()
    if payload.investigation_status is not None:
        ann.investigation_status = payload.investigation_status
    db.commit()
    db.refresh(ann)
    return {
        "id": ann.id,
        "trace_id": ann.trace_id,
        "comment": ann.comment,
        "investigation_status": ann.investigation_status,
        "created_at": ann.created_at.isoformat(),
    }


# --- Multilingual Trace Translations ---
@router.get("/traces/{trace_id}/translations")
def list_translations(
    trace_id: str,
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = (
        db.execute(
            select(TraceTranslation).where(
                TraceTranslation.trace_id == trace_id,
                TraceTranslation.workspace_id == auth.workspace.id,
            )
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": r.id,
            "trace_id": r.trace_id,
            "source_language": r.source_language,
            "target_language": r.target_language,
            "translated_summary": r.translated_summary,
            "translated_input": r.translated_input,
            "translated_output": r.translated_output,
            "translated_error": r.translated_error,
            "provider": r.provider,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/traces/{trace_id}/translate", status_code=status.HTTP_201_CREATED)
async def translate_trace_endpoint(
    trace_id: str,
    payload: TranslateRequest,
    auth: AuthContext = Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    trace = db.execute(
        select(Trace).where(Trace.id == trace_id, Trace.workspace_id == auth.workspace.id)
    ).scalar_one_or_none()
    if not trace:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trace not found.")

    lang = payload.target_language.strip().lower()
    existing = db.execute(
        select(TraceTranslation).where(
            TraceTranslation.trace_id == trace.id,
            TraceTranslation.target_language == lang,
        )
    ).scalar_one_or_none()
    if existing:
        return {
            "id": existing.id,
            "trace_id": existing.trace_id,
            "source_language": existing.source_language,
            "target_language": existing.target_language,
            "translated_summary": existing.translated_summary,
            "translated_input": existing.translated_input,
            "translated_output": existing.translated_output,
            "translated_error": existing.translated_error,
            "provider": existing.provider,
            "created_at": existing.created_at.isoformat(),
        }

    result = await translate_trace_payload(trace, lang)
    row = TraceTranslation(
        workspace_id=auth.workspace.id,
        trace_id=trace.id,
        **result,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {
        "id": row.id,
        "trace_id": row.trace_id,
        "source_language": row.source_language,
        "target_language": row.target_language,
        "translated_summary": row.translated_summary,
        "translated_input": row.translated_input,
        "translated_output": row.translated_output,
        "translated_error": row.translated_error,
        "provider": row.provider,
        "created_at": row.created_at.isoformat(),
    }
