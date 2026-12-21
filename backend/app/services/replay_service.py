from __future__ import annotations

import ipaddress
import socket
from typing import Any
from urllib.parse import urlparse

import httpx
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.redaction import redact_data
from app.models.entities import Project, ReplayRecord, Span, Trace
from app.schemas.schemas import ReplayRequest


def _validate_webhook_url(url: str) -> None:
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Project replay_webhook_url must be a valid http:// or https:// URL.",
        )

    settings = get_settings()
    if settings.allow_local_replay_webhooks:
        return

    hostname = parsed.hostname
    if hostname.lower() in {"localhost", "127.0.0.1", "::1"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Localhost/private replay webhook URLs are blocked by default. "
                "Set ALLOW_LOCAL_REPLAY_WEBHOOKS=true in local development to allow them."
            ),
        )
    try:
        resolved = socket.getaddrinfo(hostname, None)
        for item in resolved:
            ip = ipaddress.ip_address(item[4][0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Replay webhook target resolves to a private or reserved IP address.",
                )
    except HTTPException:
        raise
    except socket.gaierror as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Could not resolve replay webhook host '{hostname}'.",
        ) from exc


def _span_to_timeline_entry(span: Span, *, simulated: bool = False) -> dict[str, Any]:
    return {
        "span_id": span.id,
        "parent_span_id": span.parent_span_id,
        "name": span.name,
        "span_type": span.span_type,
        "status": span.status,
        "start_time": span.start_time.isoformat(),
        "end_time": span.end_time.isoformat() if span.end_time else None,
        "duration_ms": span.duration_ms,
        "tool_name": span.tool_name,
        "model_name": span.model_name,
        "input_data": span.input_data,
        "output_data": span.output_data,
        "error_type": span.error_type,
        "error_message": span.error_message,
        "simulated_override": simulated,
    }


def execute_replay(
    db: Session,
    project: Project,
    trace: Trace,
    request: ReplayRequest,
) -> ReplayRecord:
    """Execute one of the three explicitly differentiated Replay Studio modes."""
    spans = sorted(trace.spans or [], key=lambda s: s.start_time)

    # Mode 1: Recorded trace reconstruction (lossless read-only replay)
    if request.mode == "recorded_reconstruction":
        timeline = [_span_to_timeline_entry(s) for s in spans]
        diff_summary = {
            "mode_label": "Recorded Reconstruction",
            "honesty_notice": (
                "Reconstructed from stored trace records. No tools or LLM calls were re-executed."
            ),
            "original_status": trace.status,
            "result_status": trace.status,
            "original_duration_ms": trace.duration_ms,
            "result_duration_ms": trace.duration_ms,
            "overridden_spans": [],
            "errors_before": sum(1 for s in spans if s.status in {"error", "timeout"}),
            "errors_after": sum(1 for s in spans if s.status in {"error", "timeout"}),
            "output_changed": False,
            "original_output": trace.output_data,
            "result_output": trace.output_data,
        }
        record = ReplayRecord(
            workspace_id=trace.workspace_id,
            project_id=trace.project_id,
            source_trace_id=trace.id,
            mode=request.mode,
            executed_live=False,
            overrides_json={},
            result_timeline_json=timeline,
            diff_summary_json=diff_summary,
            status="completed",
            notes=request.notes,
        )
        db.add(record)
        db.commit()
        db.refresh(record)
        return record

    # Mode 2: Deterministic simulated execution using recorded inputs + user mocks
    if request.mode == "simulated_execution":
        timeline = []
        overridden_spans: list[str] = []
        sim_total_duration = 0.0
        errors_before = 0
        errors_after = 0

        for s in spans:
            entry = _span_to_timeline_entry(s)
            if s.status in {"error", "timeout"}:
                errors_before += 1
            override = request.span_overrides.get(s.id) or request.span_overrides.get(s.name)
            if override:
                overridden_spans.append(s.name)
                entry["simulated_override"] = True
                if override.status is not None:
                    entry["status"] = override.status.lower()
                    if override.status.lower() == "success":
                        entry["error_type"] = None
                        entry["error_message"] = None
                if override.output_data is not None:
                    entry["output_data"] = redact_data(
                        override.output_data, extra_keys=project.redaction_keys
                    )
                if override.error_message is not None:
                    entry["error_message"] = override.error_message
                if override.duration_ms is not None:
                    entry["duration_ms"] = override.duration_ms
            if entry["status"] in {"error", "timeout"}:
                errors_after += 1
            if entry["duration_ms"] is not None:
                sim_total_duration += float(entry["duration_ms"])
            timeline.append(entry)

        simulated_status = "error" if errors_after > 0 else "success"
        effective_input = (
            {**(trace.input_data if isinstance(trace.input_data, dict) else {}), **request.input_overrides}
            if request.input_overrides
            else trace.input_data
        )
        # Simulated final output uses last overridden span output if present, else recorded output
        simulated_output = trace.output_data
        for entry in reversed(timeline):
            if entry["simulated_override"] and entry.get("output_data") is not None:
                simulated_output = entry["output_data"]
                break

        diff_summary = {
            "mode_label": "Simulated Execution",
            "honesty_notice": (
                "Simulated deterministically using recorded trace inputs and user-supplied "
                "overrides. No external tools or live agent endpoints were invoked."
            ),
            "original_status": trace.status,
            "result_status": simulated_status,
            "original_duration_ms": trace.duration_ms,
            "result_duration_ms": round(sim_total_duration, 2) if timeline else trace.duration_ms,
            "overridden_spans": overridden_spans,
            "errors_before": errors_before,
            "errors_after": errors_after,
            "input_overridden": bool(request.input_overrides),
            "effective_input": redact_data(effective_input, extra_keys=project.redaction_keys),
            "output_changed": simulated_output != trace.output_data,
            "original_output": trace.output_data,
            "result_output": simulated_output,
        }
        record = ReplayRecord(
            workspace_id=trace.workspace_id,
            project_id=trace.project_id,
            source_trace_id=trace.id,
            mode=request.mode,
            executed_live=False,
            overrides_json={
                "input_overrides": redact_data(request.input_overrides, extra_keys=project.redaction_keys),
                "span_overrides": {k: v.model_dump() for k, v in request.span_overrides.items()},
            },
            result_timeline_json=timeline,
            diff_summary_json=diff_summary,
            status="completed",
            notes=request.notes,
        )
        db.add(record)
        db.commit()
        db.refresh(record)
        return record

    # Mode 3: Authorized live re-execution via project webhook
    if not request.confirm_live_execution:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Live re-execution requires explicit user confirmation "
                "(confirm_live_execution=true)."
            ),
        )
    if not project.replay_webhook_url:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "No replay_webhook_url is configured for this project. Configure a webhook "
                "endpoint in Settings before attempting live re-execution."
            ),
        )

    _validate_webhook_url(project.replay_webhook_url)

    payload = {
        "source_trace_id": trace.id,
        "trace_name": trace.name,
        "input": request.input_overrides if request.input_overrides is not None else trace.input_data,
        "metadata": trace.metadata_json,
    }

    webhook_status = "completed"
    live_output: Any = None
    live_status = "success"
    http_status_code: int | None = None
    error_detail: str | None = None

    try:
        with httpx.Client(timeout=15.0, follow_redirects=False) as client:
            resp = client.post(project.replay_webhook_url, json=payload)
        http_status_code = resp.status_code
        try:
            live_output = redact_data(resp.json(), extra_keys=project.redaction_keys)
        except Exception:
            live_output = redact_data(resp.text[:2000], extra_keys=project.redaction_keys)
        if resp.status_code >= 400:
            live_status = "error"
            webhook_status = "failed"
    except httpx.TimeoutException:
        live_status = "timeout"
        webhook_status = "failed"
        error_detail = "Replay webhook timed out after 15s."
    except Exception as exc:
        live_status = "error"
        webhook_status = "failed"
        error_detail = f"Replay webhook request failed: {type(exc).__name__}"

    diff_summary = {
        "mode_label": "Authorized Live Re-execution",
        "honesty_notice": (
            f"Sent a live HTTP POST to the configured project replay webhook "
            f"(HTTP {http_status_code if http_status_code is not None else 'no response'})."
        ),
        "webhook_url": project.replay_webhook_url,
        "http_status_code": http_status_code,
        "original_status": trace.status,
        "result_status": live_status,
        "original_output": trace.output_data,
        "result_output": live_output,
        "output_changed": live_output != trace.output_data,
        "error": error_detail,
    }

    record = ReplayRecord(
        workspace_id=trace.workspace_id,
        project_id=trace.project_id,
        source_trace_id=trace.id,
        mode=request.mode,
        executed_live=True,
        overrides_json={
            "input_overrides": redact_data(request.input_overrides, extra_keys=project.redaction_keys),
        },
        result_timeline_json=[_span_to_timeline_entry(s) for s in spans],
        diff_summary_json=diff_summary,
        status=webhook_status,
        notes=request.notes,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return record
