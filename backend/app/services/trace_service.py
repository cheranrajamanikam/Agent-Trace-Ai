from __future__ import annotations

import re
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.events import emit_domain_event
from app.core.redaction import redact_data
from app.models.entities import Agent, AgentVersion, AlertEvent, AlertRule, Project, Span, Trace
from app.plugins.manager import apply_ingest_plugins
from app.schemas.schemas import (
    DailyTrendPoint,
    DashboardMetricsResponse,
    ErrorDistributionItem,
    ProjectSummaryItem,
    SpanIngestInput,
    TraceDetailResponse,
    TraceIngestRequest,
    TraceSummaryResponse,
)
from app.services.prediction_service import MODEL_COST_PER_1K_TOKENS
from app.services.translation_service import detect_language


def slugify(value: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9]+", "-", value.strip().lower()).strip("-")
    return cleaned or "item"


def _compute_duration_ms(
    start_time: datetime,
    end_time: datetime | None,
    provided_ms: float | None,
) -> float | None:
    if provided_ms is not None:
        return round(float(provided_ms), 3)
    if end_time is not None:
        st = start_time if start_time.tzinfo else start_time.replace(tzinfo=UTC)
        et = end_time if end_time.tzinfo else end_time.replace(tzinfo=UTC)
        delta = (et - st).total_seconds() * 1000.0
        return round(max(0.0, delta), 3)
    return None


def _normalize_dt(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _estimate_cost(model_name: str | None, total_tokens: int | None) -> float | None:
    if not total_tokens or total_tokens <= 0:
        return None
    rate = MODEL_COST_PER_1K_TOKENS.get((model_name or "").strip(), 0.00025)
    return round((total_tokens / 1000.0) * rate, 6)


def _upsert_agent(
    db: Session,
    project: Project,
    agent_name: str | None,
    agent_version: str | None,
    model_name: str | None,
) -> None:
    if not agent_name or not agent_name.strip():
        return
    clean_name = agent_name.strip()[:160]
    agent = db.execute(
        select(Agent).where(Agent.project_id == project.id, Agent.name == clean_name)
    ).scalar_one_or_none()
    if not agent:
        agent = Agent(
            workspace_id=project.workspace_id,
            project_id=project.id,
            name=clean_name,
        )
        db.add(agent)
        db.flush()
    else:
        agent.last_seen_at = datetime.now(UTC)

    if agent_version and agent_version.strip():
        ver_str = agent_version.strip()[:64]
        existing_ver = db.execute(
            select(AgentVersion).where(
                AgentVersion.agent_id == agent.id, AgentVersion.version == ver_str
            )
        ).scalar_one_or_none()
        if not existing_ver:
            db.add(AgentVersion(agent_id=agent.id, version=ver_str, model_name=model_name))


def _evaluate_alert_rules(db: Session, trace: Trace) -> None:
    rules = (
        db.execute(
            select(AlertRule).where(
                AlertRule.workspace_id == trace.workspace_id,
                AlertRule.enabled.is_(True),
            )
        )
        .scalars()
        .all()
    )
    for rule in rules:
        if rule.project_id and rule.project_id != trace.project_id:
            continue
        observed: float | None = None
        if rule.metric == "latency_ms" and trace.duration_ms is not None:
            observed = float(trace.duration_ms)
        elif rule.metric == "error_flag":
            observed = 1.0 if trace.status in {"error", "timeout"} else 0.0
        elif rule.metric == "cost_usd" and trace.estimated_cost_usd is not None:
            observed = float(trace.estimated_cost_usd)
        elif rule.metric == "tokens" and trace.total_tokens is not None:
            observed = float(trace.total_tokens)

        if observed is None:
            continue

        triggered = (
            (rule.operator == "gt" and observed > rule.threshold)
            or (rule.operator == "gte" and observed >= rule.threshold)
            or (rule.operator == "lt" and observed < rule.threshold)
        )
        if not triggered:
            continue

        fingerprint = f"{rule.id}:{trace.project_id}:{rule.metric}:{datetime.now(UTC).strftime('%Y-%m-%d-%H')}"
        existing = db.execute(
            select(AlertEvent).where(
                AlertEvent.workspace_id == trace.workspace_id,
                AlertEvent.fingerprint == fingerprint,
            )
        ).scalar_one_or_none()
        if existing:
            continue

        alert = AlertEvent(
            workspace_id=trace.workspace_id,
            rule_id=rule.id,
            fingerprint=fingerprint,
            severity=rule.severity,
            message=f"Alert '{rule.name}': {rule.metric} observed={round(observed, 4)} ({rule.operator} {rule.threshold}) on trace '{trace.name}'.",
            observed_value=round(observed, 4),
            status="open",
            delivery_status="recorded",
        )
        db.add(alert)
        db.flush()
        emit_domain_event(
            db,
            trace.workspace_id,
            "alert.triggered",
            {
                "alert_id": alert.id,
                "rule_name": rule.name,
                "severity": rule.severity,
                "message": alert.message,
                "trace_id": trace.id,
            },
            project_id=trace.project_id,
            commit=False,
        )


def ingest_trace(
    db: Session,
    project: Project,
    payload: TraceIngestRequest,
) -> tuple[Trace, bool]:
    """Validate, redact, run plugins, deduplicate, persist trace + spans, and emit outbox event."""
    if payload.idempotency_key:
        existing = db.execute(
            select(Trace)
            .options(selectinload(Trace.spans))
            .where(
                Trace.project_id == project.id,
                Trace.idempotency_key == payload.idempotency_key.strip(),
            )
        ).scalar_one_or_none()
        if existing:
            return existing, True

    extra_keys = project.redaction_keys if isinstance(project.redaction_keys, list) else []

    start_time = _normalize_dt(payload.start_time) or datetime.now(UTC)
    end_time = _normalize_dt(payload.end_time)
    duration_ms = _compute_duration_ms(start_time, end_time, payload.duration_ms)

    primary_model = payload.model_name
    total_tokens = payload.total_tokens
    token_sum = 0
    saw_tokens = False
    for s in payload.spans:
        if not primary_model and s.model_name:
            primary_model = s.model_name
        if s.tokens_in is not None or s.tokens_out is not None:
            saw_tokens = True
            token_sum += (s.tokens_in or 0) + (s.tokens_out or 0)
    if total_tokens is None and saw_tokens:
        total_tokens = token_sum

    redacted_dict = {
        "input_data": redact_data(payload.input_data, extra_keys=extra_keys),
        "output_data": redact_data(payload.output_data, extra_keys=extra_keys),
        "error_message": redact_data(payload.error_message, extra_keys=extra_keys)
        if payload.error_message
        else None,
        "error_traceback": redact_data(payload.error_traceback, extra_keys=extra_keys)
        if payload.error_traceback
        else None,
        "metadata_json": redact_data(payload.metadata_json or {}, extra_keys=extra_keys),
        "tags": list(dict.fromkeys(str(t).strip() for t in payload.tags if str(t).strip())),
        "duration_ms": duration_ms,
    }
    redacted_dict = apply_ingest_plugins(db, project.workspace_id, redacted_dict)
    detected_lang = detect_language([redacted_dict["input_data"], redacted_dict["output_data"]])
    est_cost = _estimate_cost(primary_model, total_tokens)

    trace = Trace(
        workspace_id=project.workspace_id,
        project_id=project.id,
        external_trace_id=payload.external_trace_id,
        idempotency_key=payload.idempotency_key.strip() if payload.idempotency_key else None,
        agent_name=(payload.agent_name or payload.name).strip()[:160],
        agent_version=payload.agent_version.strip()[:64] if payload.agent_version else None,
        session_id=payload.session_id.strip()[:128] if payload.session_id else None,
        name=payload.name,
        status=payload.status.lower(),
        start_time=start_time,
        end_time=end_time,
        duration_ms=duration_ms,
        input_data=redacted_dict["input_data"],
        output_data=redacted_dict["output_data"],
        error_type=payload.error_type,
        error_message=redacted_dict["error_message"],
        error_traceback=redacted_dict["error_traceback"],
        model_name=primary_model,
        total_tokens=total_tokens,
        estimated_cost_usd=est_cost,
        detected_language=detected_lang,
        metadata_json=redacted_dict["metadata_json"],
        tags=redacted_dict["tags"],
    )
    db.add(trace)
    db.flush()

    _upsert_agent(db, project, trace.agent_name, trace.agent_version, primary_model)

    id_map: dict[str, str] = {}
    prepared_spans: list[tuple[SpanIngestInput, Span]] = []

    for s in payload.spans:
        s_start = _normalize_dt(s.start_time) or start_time
        s_end = _normalize_dt(s.end_time)
        s_dur = _compute_duration_ms(s_start, s_end, s.duration_ms)
        span_obj = Span(
            trace_id=trace.id,
            parent_span_id=None,
            name=s.name,
            span_type=s.span_type.lower(),
            status=s.status.lower(),
            start_time=s_start,
            end_time=s_end,
            duration_ms=s_dur,
            input_data=redact_data(s.input_data, extra_keys=extra_keys),
            output_data=redact_data(s.output_data, extra_keys=extra_keys),
            error_type=s.error_type,
            error_message=redact_data(s.error_message, extra_keys=extra_keys)
            if s.error_message
            else None,
            error_traceback=redact_data(s.error_traceback, extra_keys=extra_keys)
            if s.error_traceback
            else None,
            model_name=s.model_name,
            tool_name=s.tool_name,
            tokens_in=s.tokens_in,
            tokens_out=s.tokens_out,
            metadata_json=redact_data(s.metadata_json or {}, extra_keys=extra_keys),
        )
        db.add(span_obj)
        prepared_spans.append((s, span_obj))

    db.flush()

    for s_input, span_obj in prepared_spans:
        if s_input.id:
            id_map[s_input.id] = span_obj.id
    for s_input, span_obj in prepared_spans:
        if s_input.parent_span_id:
            span_obj.parent_span_id = id_map.get(s_input.parent_span_id, s_input.parent_span_id)

    _evaluate_alert_rules(db, trace)

    event_type = "trace.failed" if trace.status in {"error", "timeout"} else "trace.ingested"
    emit_domain_event(
        db,
        project.workspace_id,
        event_type,
        {
            "trace_id": trace.id,
            "project_id": project.id,
            "project_name": project.name,
            "name": trace.name,
            "agent_name": trace.agent_name,
            "status": trace.status,
            "duration_ms": trace.duration_ms,
            "model_name": trace.model_name,
            "span_count": len(prepared_spans),
            "error_type": trace.error_type,
            "detected_language": trace.detected_language,
            "start_time": trace.start_time.isoformat(),
        },
        project_id=project.id,
        commit=False,
    )

    db.commit()
    db.refresh(trace)
    return trace, False


def _otlp_attr_value(val: dict[str, Any]) -> Any:
    for key in ("stringValue", "intValue", "doubleValue", "boolValue"):
        if key in val:
            if key == "intValue":
                try:
                    return int(val[key])
                except (ValueError, TypeError):
                    return val[key]
            return val[key]
    if "arrayValue" in val:
        return [_otlp_attr_value(v) for v in val["arrayValue"].get("values", [])]
    if "kvlistValue" in val:
        return {
            item.get("key", ""): _otlp_attr_value(item.get("value", {}))
            for item in val["kvlistValue"].get("values", [])
        }
    return None


def _otlp_ns_to_dt(ns_value: Any) -> datetime:
    try:
        return datetime.fromtimestamp(int(ns_value) / 1_000_000_000, tz=UTC)
    except Exception:
        return datetime.now(UTC)


def ingest_otlp_payload(
    db: Session,
    project: Project,
    otlp_body: dict[str, Any],
) -> list[Trace]:
    grouped: dict[str, list[SpanIngestInput]] = {}
    root_names: dict[str, str] = {}
    root_start: dict[str, datetime] = {}
    root_end: dict[str, datetime] = {}
    root_status: dict[str, str] = {}

    for resource_span in otlp_body.get("resourceSpans", []):
        resource_attrs = {
            a.get("key", ""): _otlp_attr_value(a.get("value", {}))
            for a in resource_span.get("resource", {}).get("attributes", [])
        }
        for scope_span in resource_span.get("scopeSpans", []):
            for raw in scope_span.get("spans", []):
                ext_trace_id = str(raw.get("traceId", "otlp-trace"))
                span_id = str(raw.get("spanId", ""))
                parent_id = raw.get("parentSpanId") or None
                attrs = {
                    a.get("key", ""): _otlp_attr_value(a.get("value", {}))
                    for a in raw.get("attributes", [])
                }
                start_dt = _otlp_ns_to_dt(raw.get("startTimeUnixNano"))
                end_dt = _otlp_ns_to_dt(raw.get("endTimeUnixNano"))
                status_code = raw.get("status", {}).get("code", 0)
                status = "error" if status_code in (2, "STATUS_CODE_ERROR") else "success"
                error_msg = raw.get("status", {}).get("message") or None
                model_name = (
                    attrs.get("gen_ai.request.model")
                    or attrs.get("llm.model_name")
                    or attrs.get("model")
                )
                tool_name = attrs.get("tool.name") or attrs.get("gen_ai.tool.name")
                span_type = "llm" if model_name else ("tool" if tool_name else "function")
                if attrs.get("http.method"):
                    span_type = "http"

                span_input = SpanIngestInput(
                    id=span_id or None,
                    parent_span_id=str(parent_id) if parent_id else None,
                    name=str(raw.get("name", "otlp-span")),
                    span_type=span_type,
                    status=status,
                    start_time=start_dt,
                    end_time=end_dt,
                    model_name=str(model_name) if model_name else None,
                    tool_name=str(tool_name) if tool_name else None,
                    tokens_in=attrs.get("gen_ai.usage.input_tokens"),
                    tokens_out=attrs.get("gen_ai.usage.output_tokens"),
                    error_message=error_msg,
                    metadata_json={**resource_attrs, **attrs},
                )
                grouped.setdefault(ext_trace_id, []).append(span_input)
                if ext_trace_id not in root_start or start_dt < root_start[ext_trace_id]:
                    root_start[ext_trace_id] = start_dt
                if ext_trace_id not in root_end or end_dt > root_end[ext_trace_id]:
                    root_end[ext_trace_id] = end_dt
                if not parent_id:
                    root_names[ext_trace_id] = span_input.name
                if status == "error":
                    root_status[ext_trace_id] = "error"

    traces: list[Trace] = []
    for ext_id, spans in grouped.items():
        req = TraceIngestRequest(
            external_trace_id=ext_id,
            idempotency_key=f"otlp:{ext_id}",
            name=root_names.get(ext_id, spans[0].name),
            status=root_status.get(ext_id, "success"),
            start_time=root_start[ext_id],
            end_time=root_end[ext_id],
            metadata_json={"source": "otlp"},
            tags=["otlp"],
            spans=spans,
        )
        t, _ = ingest_trace(db, project, req)
        traces.append(t)
    return traces


def serialize_trace_summary(trace: Trace, project_name: str | None = None) -> TraceSummaryResponse:
    spans = trace.spans or []
    tools = sorted({s.tool_name for s in spans if s.tool_name})
    error_spans = sum(1 for s in spans if s.status in {"error", "timeout"})
    return TraceSummaryResponse(
        id=trace.id,
        workspace_id=trace.workspace_id,
        project_id=trace.project_id,
        project_name=project_name or (trace.project.name if trace.project else None),
        external_trace_id=trace.external_trace_id,
        agent_name=trace.agent_name,
        agent_version=trace.agent_version,
        session_id=trace.session_id,
        name=trace.name,
        status=trace.status,
        start_time=trace.start_time,
        end_time=trace.end_time,
        duration_ms=trace.duration_ms,
        error_type=trace.error_type,
        error_message=trace.error_message,
        model_name=trace.model_name,
        total_tokens=trace.total_tokens,
        estimated_cost_usd=trace.estimated_cost_usd,
        detected_language=trace.detected_language,
        tags=trace.tags or [],
        span_count=len(spans),
        error_span_count=error_spans,
        tools_used=tools,
        created_at=trace.created_at,
    )


def serialize_trace_detail(trace: Trace) -> TraceDetailResponse:
    summary = serialize_trace_summary(trace)
    return TraceDetailResponse(
        **summary.model_dump(),
        input_data=trace.input_data,
        output_data=trace.output_data,
        error_traceback=trace.error_traceback,
        metadata_json=trace.metadata_json or {},
        spans=sorted(trace.spans, key=lambda s: s.start_time),
    )


def query_traces(
    db: Session,
    workspace_id: str,
    *,
    project_id: str | None = None,
    status: str | None = None,
    search: str | None = None,
    model: str | None = None,
    tool: str | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    sort_by: str = "start_time",
    sort_order: str = "desc",
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[TraceSummaryResponse], int]:
    stmt = (
        select(Trace)
        .options(selectinload(Trace.spans), selectinload(Trace.project))
        .where(Trace.workspace_id == workspace_id)
    )

    if project_id:
        stmt = stmt.where(Trace.project_id == project_id)
    if status:
        stmt = stmt.where(Trace.status == status.lower())
    if model:
        stmt = stmt.where(Trace.model_name == model)
    if date_from:
        stmt = stmt.where(Trace.start_time >= _normalize_dt(date_from))
    if date_to:
        stmt = stmt.where(Trace.start_time <= _normalize_dt(date_to))
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Trace.name.ilike(pattern),
                Trace.id.ilike(pattern),
                Trace.agent_name.ilike(pattern),
                Trace.external_trace_id.ilike(pattern),
                Trace.error_message.ilike(pattern),
                Trace.error_type.ilike(pattern),
                Trace.model_name.ilike(pattern),
            )
        )
    if tool:
        tool_subq = select(Span.trace_id).where(Span.tool_name == tool)
        stmt = stmt.where(Trace.id.in_(tool_subq))

    count_stmt = select(func.count()).select_from(stmt.subquery())
    total = int(db.execute(count_stmt).scalar_one())

    order_col = Trace.duration_ms if sort_by == "duration_ms" else Trace.start_time
    stmt = stmt.order_by(order_col.asc() if sort_order == "asc" else order_col.desc())
    stmt = stmt.offset((page - 1) * page_size).limit(page_size)

    rows = db.execute(stmt).scalars().all()
    items = [serialize_trace_summary(row) for row in rows]
    return items, total


def _percentile(values: list[float], p: float) -> float:
    if not values:
        return 0.0
    sorted_vals = sorted(values)
    idx = (len(sorted_vals) - 1) * p
    low = int(idx)
    high = min(low + 1, len(sorted_vals) - 1)
    frac = idx - low
    return round(sorted_vals[low] + (sorted_vals[high] - sorted_vals[low]) * frac, 2)


def compute_dashboard_metrics(
    db: Session,
    workspace_id: str,
    project_id: str | None = None,
) -> DashboardMetricsResponse:
    stmt = (
        select(Trace)
        .options(selectinload(Trace.spans), selectinload(Trace.project))
        .where(Trace.workspace_id == workspace_id)
    )
    if project_id:
        stmt = stmt.where(Trace.project_id == project_id)

    traces = db.execute(stmt.order_by(Trace.start_time.desc())).scalars().all()

    total_traces = len(traces)
    success_count = sum(1 for t in traces if t.status == "success")
    error_count = sum(1 for t in traces if t.status == "error")
    timeout_count = sum(1 for t in traces if t.status == "timeout")
    running_count = sum(1 for t in traces if t.status == "running")
    failed_total = error_count + timeout_count

    success_rate = round((success_count / total_traces) * 100.0, 1) if total_traces > 0 else 0.0
    failure_rate = round((failed_total / total_traces) * 100.0, 1) if total_traces > 0 else 0.0
    durations = [float(t.duration_ms) for t in traces if t.duration_ms is not None]
    avg_duration = round(sum(durations) / len(durations), 2) if durations else 0.0
    p95_duration = _percentile(durations, 0.95)
    p99_duration = _percentile(durations, 0.99)
    total_spans = sum(len(t.spans) for t in traces)
    total_tokens = sum(int(t.total_tokens or 0) for t in traces)
    estimated_cost_usd = round(sum(float(t.estimated_cost_usd or 0.0) for t in traces), 6)

    tool_spans_total = 0
    tool_spans_failed = 0
    error_buckets: dict[tuple[str, str], int] = {}
    models_set: set[str] = set()
    tools_set: set[str] = set()
    for t in traces:
        if t.model_name:
            models_set.add(t.model_name)
        if t.status in {"error", "timeout"}:
            label = t.error_type or ("Timeout" if t.status == "timeout" else "ExecutionError")
            key = (label, "trace_error")
            error_buckets[key] = error_buckets.get(key, 0) + 1
        for s in t.spans:
            if s.model_name:
                models_set.add(s.model_name)
            if s.tool_name:
                tools_set.add(s.tool_name)
            if s.span_type == "tool":
                tool_spans_total += 1
                if s.status in {"error", "timeout"}:
                    tool_spans_failed += 1
                    label = f"Tool: {s.tool_name or s.name}"
                    key = (label, "tool_failure")
                    error_buckets[key] = error_buckets.get(key, 0) + 1

    tool_failure_rate = (
        round((tool_spans_failed / tool_spans_total) * 100.0, 1) if tool_spans_total > 0 else 0.0
    )

    error_distribution = [
        ErrorDistributionItem(label=label, count=count, category=cat)
        for (label, cat), count in sorted(error_buckets.items(), key=lambda x: x[1], reverse=True)[:8]
    ]

    today = datetime.now(UTC).date()
    day_map: dict[str, list[Trace]] = {
        (today - timedelta(days=offset)).isoformat(): [] for offset in range(13, -1, -1)
    }
    for t in traces:
        dt = t.start_time if t.start_time.tzinfo else t.start_time.replace(tzinfo=UTC)
        key = dt.date().isoformat()
        if key in day_map:
            day_map[key].append(t)

    daily_trend: list[DailyTrendPoint] = []
    for date_str, day_traces in day_map.items():
        d_durs = [float(x.duration_ms) for x in day_traces if x.duration_ms is not None]
        daily_trend.append(
            DailyTrendPoint(
                date=date_str,
                total=len(day_traces),
                success=sum(1 for x in day_traces if x.status == "success"),
                error=sum(1 for x in day_traces if x.status in {"error", "timeout"}),
                avg_duration_ms=round(sum(d_durs) / len(d_durs), 2) if d_durs else 0.0,
            )
        )

    projects = (
        db.execute(
            select(Project).where(Project.workspace_id == workspace_id).order_by(Project.created_at.asc())
        )
        .scalars()
        .all()
    )
    all_ws_traces = (
        traces
        if not project_id
        else db.execute(select(Trace).where(Trace.workspace_id == workspace_id)).scalars().all()
    )
    proj_stats: dict[str, tuple[int, int]] = {}
    for t in all_ws_traces:
        tc, ec = proj_stats.get(t.project_id, (0, 0))
        proj_stats[t.project_id] = (tc + 1, ec + (1 if t.status in {"error", "timeout"} else 0))

    projects_summary = [
        ProjectSummaryItem(
            id=p.id,
            name=p.name,
            environment=p.environment,
            trace_count=proj_stats.get(p.id, (0, 0))[0],
            error_count=proj_stats.get(p.id, (0, 0))[1],
            success_rate=round(
                ((proj_stats[p.id][0] - proj_stats[p.id][1]) / proj_stats[p.id][0]) * 100.0, 1
            )
            if proj_stats.get(p.id, (0, 0))[0] > 0
            else 0.0,
        )
        for p in projects
    ]

    return DashboardMetricsResponse(
        total_traces=total_traces,
        success_count=success_count,
        error_count=error_count,
        timeout_count=timeout_count,
        running_count=running_count,
        success_rate=success_rate,
        failure_rate=failure_rate,
        tool_failure_rate=tool_failure_rate,
        avg_duration_ms=avg_duration,
        p95_duration_ms=p95_duration,
        p99_duration_ms=p99_duration,
        total_tokens=total_tokens,
        estimated_cost_usd=estimated_cost_usd,
        total_spans=total_spans,
        error_distribution=error_distribution,
        daily_trend=daily_trend,
        recent_traces=[serialize_trace_summary(t) for t in traces[:8]],
        projects_summary=projects_summary,
        available_models=sorted(models_set),
        available_tools=sorted(tools_set),
    )
