from __future__ import annotations

import re
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.events import emit_domain_event
from app.models.entities import PluginRecord
from app.plugins.sdk import AgentTracePlugin, PluginManifest

_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")


def _scrub_emails(val: Any) -> Any:
    if isinstance(val, str):
        return _EMAIL_RE.sub("[EMAIL_REDACTED]", val)
    if isinstance(val, dict):
        return {k: _scrub_emails(v) for k, v in val.items()}
    if isinstance(val, list):
        return [_scrub_emails(i) for i in val]
    return val


class PIIEmailScrubberPlugin(AgentTracePlugin):
    manifest = PluginManifest(
        plugin_id="agenttrace.pii-email-scrubber",
        name="PII Email Scrubber",
        version="1.0.0",
        description="Redacts email addresses inside trace inputs, outputs, and error messages before DB storage.",
        permissions=("traces:write",),
        config_schema={"replacement": {"type": "string", "default": "[EMAIL_REDACTED]"}},
        tested_status="verified",
    )

    def on_trace_before_save(
        self, trace_payload: dict[str, Any], config: dict[str, Any]
    ) -> dict[str, Any]:
        replacement = str(config.get("replacement") or "[EMAIL_REDACTED]")

        def _scrub(val: Any) -> Any:
            if isinstance(val, str):
                return _EMAIL_RE.sub(replacement, val)
            if isinstance(val, dict):
                return {k: _scrub(v) for k, v in val.items()}
            if isinstance(val, list):
                return [_scrub(i) for i in val]
            return val

        trace_payload["input_data"] = _scrub(trace_payload.get("input_data"))
        trace_payload["output_data"] = _scrub(trace_payload.get("output_data"))
        if trace_payload.get("error_message"):
            trace_payload["error_message"] = _scrub(trace_payload["error_message"])
        meta = dict(trace_payload.get("metadata_json") or {})
        meta["plugin_pii_email_scrubber"] = True
        trace_payload["metadata_json"] = meta
        return trace_payload

    def health_check(self, config: dict[str, Any]) -> dict[str, Any]:
        return {"status": "healthy", "replacement": config.get("replacement", "[EMAIL_REDACTED]")}


class LatencyBudgetPlugin(AgentTracePlugin):
    manifest = PluginManifest(
        plugin_id="agenttrace.latency-budget-evaluator",
        name="Latency Budget Tagger",
        version="1.0.0",
        description="Automatically tags incoming traces exceeding a configurable latency budget (ms).",
        permissions=("traces:write",),
        config_schema={"budget_ms": {"type": "number", "default": 1000}},
        tested_status="verified",
    )

    def on_trace_before_save(
        self, trace_payload: dict[str, Any], config: dict[str, Any]
    ) -> dict[str, Any]:
        budget = float(config.get("budget_ms") or 1000.0)
        dur = trace_payload.get("duration_ms")
        tags = list(trace_payload.get("tags") or [])
        if isinstance(dur, (int, float)) and dur > budget and "slow-budget-exceeded" not in tags:
            tags.append("slow-budget-exceeded")
        trace_payload["tags"] = tags
        return trace_payload

    def health_check(self, config: dict[str, Any]) -> dict[str, Any]:
        return {"status": "healthy", "budget_ms": float(config.get("budget_ms") or 1000.0)}


class OTelOTLPPlugin(AgentTracePlugin):
    manifest = PluginManifest(
        plugin_id="agenttrace.otel-otlp",
        name="OpenTelemetry OTLP/JSON Adapter",
        version="1.0.0",
        description="Enables standard OTLP/JSON resourceSpans ingestion at POST /api/v1/traces/ingest/otlp.",
        permissions=("traces:ingest",),
        config_schema={"endpoint": {"type": "string", "default": "/api/v1/traces/ingest/otlp"}},
        tested_status="verified",
    )

    def health_check(self, _config: dict[str, Any]) -> dict[str, Any]:
        return {"status": "healthy", "endpoint": "/api/v1/traces/ingest/otlp"}


PLUGIN_REGISTRY: dict[str, AgentTracePlugin] = {
    p.manifest.plugin_id: p
    for p in (
        PIIEmailScrubberPlugin(),
        LatencyBudgetPlugin(),
        OTelOTLPPlugin(),
    )
}


def list_catalog() -> list[dict[str, Any]]:
    return [
        {
            "plugin_id": p.manifest.plugin_id,
            "name": p.manifest.name,
            "version": p.manifest.version,
            "description": p.manifest.description,
            "compatibility": p.manifest.compatibility,
            "permissions": list(p.manifest.permissions),
            "config_schema": p.manifest.config_schema,
            "tested_status": p.manifest.tested_status,
        }
        for p in PLUGIN_REGISTRY.values()
    ]


def apply_ingest_plugins(
    db: Session,
    workspace_id: str,
    trace_payload: dict[str, Any],
) -> dict[str, Any]:
    """Run enabled workspace plugins safely (isolated error handling, never drops trace)."""
    installed = (
        db.execute(
            select(PluginRecord).where(
                PluginRecord.workspace_id == workspace_id,
                PluginRecord.enabled.is_(True),
            )
        )
        .scalars()
        .all()
    )
    current = trace_payload
    for rec in installed:
        plugin = PLUGIN_REGISTRY.get(rec.plugin_id)
        if not plugin:
            continue
        try:
            current = plugin.on_trace_before_save(dict(current), rec.config_json or {})
            rec.health_status = "healthy"
            rec.last_error = None
        except Exception as exc:
            rec.health_status = "error"
            rec.last_error = f"{type(exc).__name__}: {exc}"
    return current


def emit_plugin_status(db: Session, rec: PluginRecord) -> None:
    emit_domain_event(
        db,
        rec.workspace_id,
        "plugin.status_changed",
        {
            "plugin_id": rec.plugin_id,
            "name": rec.name,
            "enabled": rec.enabled,
            "health_status": rec.health_status,
        },
    )
