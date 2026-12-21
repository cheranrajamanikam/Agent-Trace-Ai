"""Duck-typed OpenTelemetry OTLP/JSON span exporter helper for AgentTrace AI."""

from __future__ import annotations

import json
import urllib.request
from typing import Any


class AgentTraceOTLPExporter:
    """Posts standard OpenTelemetry OTLP/JSON payloads to AgentTrace."""

    def __init__(self, api_key: str, *, endpoint: str = "http://localhost:8000", timeout: float = 5.0) -> None:
        self.api_key = api_key
        self.url = f"{endpoint.rstrip('/')}/api/v1/traces/ingest/otlp"
        self.timeout = timeout

    def export_json(self, resource_spans_payload: dict[str, Any]) -> dict[str, Any]:
        body = json.dumps(resource_spans_payload).encode("utf-8")
        req = urllib.request.Request(
            self.url,
            data=body,
            headers={"Content-Type": "application/json", "X-API-Key": self.api_key},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=self.timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
