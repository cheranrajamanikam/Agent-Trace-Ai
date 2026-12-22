from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from failtape.client import TraceContext


def _iso_to_ns(iso_str: str | None) -> str:
    if not iso_str:
        return str(int(datetime.now(UTC).timestamp() * 1_000_000_000))
    try:
        dt = datetime.fromisoformat(iso_str)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        return str(int(dt.timestamp() * 1_000_000_000))
    except ValueError:
        return str(int(datetime.now(UTC).timestamp() * 1_000_000_000))


def trace_to_otlp_json(trace: TraceContext, *, service_name: str = "failtape-agent") -> dict[str, Any]:
    """Export a FailTape trace into OpenTelemetry OTLP/JSON format."""
    otlp_spans: list[dict[str, Any]] = []
    for s in trace._spans:
        attrs: list[dict[str, Any]] = [
            {"key": "failtape.span_type", "value": {"stringValue": s.span_type}},
        ]
        if s.model_name:
            attrs.append({"key": "gen_ai.request.model", "value": {"stringValue": s.model_name}})
        if s.tool_name:
            attrs.append({"key": "gen_ai.tool.name", "value": {"stringValue": s.tool_name}})
        if s.tokens_in is not None:
            attrs.append({"key": "gen_ai.usage.input_tokens", "value": {"intValue": str(s.tokens_in)}})
        if s.tokens_out is not None:
            attrs.append({"key": "gen_ai.usage.output_tokens", "value": {"intValue": str(s.tokens_out)}})

        otlp_spans.append(
            {
                "traceId": trace.external_trace_id.replace("-", "")[:32].ljust(32, "0"),
                "spanId": s.id.replace("-", "")[:16].ljust(16, "0"),
                "parentSpanId": (s.parent_span_id or "").replace("-", "")[:16],
                "name": s.name,
                "startTimeUnixNano": _iso_to_ns(s.start_time),
                "endTimeUnixNano": _iso_to_ns(s.end_time or s.start_time),
                "attributes": attrs,
                "status": {
                    "code": 2 if s.status in {"error", "timeout"} else 1,
                    "message": s.error_message or "",
                },
            }
        )

    return {
        "resourceSpans": [
            {
                "resource": {
                    "attributes": [
                        {"key": "service.name", "value": {"stringValue": service_name}},
                    ]
                },
                "scopeSpans": [
                    {
                        "scope": {"name": "failtape.sdk", "version": "0.2.0"},
                        "spans": otlp_spans,
                    }
                ],
            }
        ]
    }
