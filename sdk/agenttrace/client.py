from __future__ import annotations

import contextvars
import json
import logging
import time
import traceback
import urllib.error
import urllib.request
import uuid
from collections.abc import Callable, Iterable
from datetime import UTC, datetime
from types import TracebackType
from typing import Any, Self

from agenttrace.redaction import redact_data

logger = logging.getLogger("agenttrace")

_ACTIVE_SPAN_ID: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "agenttrace_active_span_id", default=None
)


def _utcnow_iso() -> str:
    return datetime.now(UTC).isoformat()


def _safe_jsonable(value: Any) -> Any:
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if isinstance(value, dict):
        return {str(k): _safe_jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_safe_jsonable(item) for item in value]
    return repr(value)


class SpanContext:
    """Context manager representing a single nested operation inside a trace."""

    def __init__(
        self,
        trace: TraceContext,
        name: str,
        *,
        span_type: str = "function",
        parent_span_id: str | None = None,
        input: Any | None = None,
        model: str | None = None,
        tool_name: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> None:
        self.id = str(uuid.uuid4())
        self._trace = trace
        self.name = name
        self.span_type = span_type
        self.parent_span_id = parent_span_id
        self.status = "running"
        self.input_data = _safe_jsonable(input)
        self.output_data: Any | None = None
        self.error_type: str | None = None
        self.error_message: str | None = None
        self.error_traceback: str | None = None
        self.model_name = model
        self.tool_name = tool_name
        self.tokens_in: int | None = None
        self.tokens_out: int | None = None
        self.metadata_json: dict[str, Any] = _safe_jsonable(metadata or {})
        self.start_time = _utcnow_iso()
        self.end_time: str | None = None
        self.duration_ms: float | None = None
        self._perf_start: float = 0.0
        self._ctx_token: contextvars.Token[str | None] | None = None

    def set_input(self, value: Any) -> SpanContext:
        self.input_data = _safe_jsonable(value)
        return self

    def set_output(self, value: Any) -> SpanContext:
        self.output_data = _safe_jsonable(value)
        return self

    def set_tokens(self, *, tokens_in: int | None = None, tokens_out: int | None = None) -> SpanContext:
        if tokens_in is not None:
            self.tokens_in = int(tokens_in)
        if tokens_out is not None:
            self.tokens_out = int(tokens_out)
        return self

    def set_metadata(self, key: str, value: Any) -> SpanContext:
        self.metadata_json[key] = _safe_jsonable(value)
        return self

    def span(
        self,
        name: str,
        *,
        span_type: str = "function",
        input: Any | None = None,
        model: str | None = None,
        tool_name: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> SpanContext:
        return self._trace.span(
            name,
            span_type=span_type,
            parent_span_id=self.id,
            input=input,
            model=model,
            tool_name=tool_name,
            metadata=metadata,
        )

    def to_payload(self, extra_redaction_keys: Iterable[str] | None = None) -> dict[str, Any]:
        return {
            "id": self.id,
            "parent_span_id": self.parent_span_id,
            "name": self.name,
            "span_type": self.span_type,
            "status": self.status,
            "start_time": self.start_time,
            "end_time": self.end_time,
            "duration_ms": self.duration_ms,
            "input_data": redact_data(self.input_data, extra_keys=extra_redaction_keys),
            "output_data": redact_data(self.output_data, extra_keys=extra_redaction_keys),
            "error_type": self.error_type,
            "error_message": redact_data(self.error_message, extra_keys=extra_redaction_keys)
            if self.error_message
            else None,
            "error_traceback": redact_data(self.error_traceback, extra_keys=extra_redaction_keys)
            if self.error_traceback
            else None,
            "model_name": self.model_name,
            "tool_name": self.tool_name,
            "tokens_in": self.tokens_in,
            "tokens_out": self.tokens_out,
            "metadata_json": redact_data(self.metadata_json, extra_keys=extra_redaction_keys),
        }

    def __enter__(self) -> Self:
        if self.parent_span_id is None:
            self.parent_span_id = _ACTIVE_SPAN_ID.get()
        self.start_time = _utcnow_iso()
        self._perf_start = time.perf_counter()
        self._ctx_token = _ACTIVE_SPAN_ID.set(self.id)
        self._trace._register_span(self)
        return self

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        exc_tb: TracebackType | None,
    ) -> bool:
        self.end_time = _utcnow_iso()
        self.duration_ms = round((time.perf_counter() - self._perf_start) * 1000.0, 3)
        if exc is not None:
            self.status = "timeout" if isinstance(exc, TimeoutError) else "error"
            self.error_type = type(exc).__name__
            self.error_message = str(exc)
            self.error_traceback = "".join(traceback.format_exception(exc_type, exc, exc_tb))
        elif self.status == "running":
            self.status = "success"
        if self._ctx_token is not None:
            _ACTIVE_SPAN_ID.reset(self._ctx_token)
        return False


class TraceContext:
    """Context manager representing a complete AI agent execution trace."""

    def __init__(
        self,
        client: AgentTrace,
        name: str,
        *,
        input: Any | None = None,
        model: str | None = None,
        metadata: dict[str, Any] | None = None,
        tags: list[str] | None = None,
        external_trace_id: str | None = None,
    ) -> None:
        self._client = client
        self.external_trace_id = external_trace_id or str(uuid.uuid4())
        self.name = name
        self.status = "running"
        self.input_data = _safe_jsonable(input)
        self.output_data: Any | None = None
        self.error_type: str | None = None
        self.error_message: str | None = None
        self.error_traceback: str | None = None
        self.model_name = model
        self.metadata_json: dict[str, Any] = _safe_jsonable(metadata or {})
        self.tags: list[str] = list(tags or [])
        self.start_time = _utcnow_iso()
        self.end_time: str | None = None
        self.duration_ms: float | None = None
        self._perf_start: float = 0.0
        self._spans: list[SpanContext] = []
        self._outer_span_token: contextvars.Token[str | None] | None = None
        self.trace_id: str | None = None

    def _register_span(self, span: SpanContext) -> None:
        self._spans.append(span)

    def set_input(self, value: Any) -> TraceContext:
        self.input_data = _safe_jsonable(value)
        return self

    def set_output(self, value: Any) -> TraceContext:
        self.output_data = _safe_jsonable(value)
        return self

    def set_metadata(self, key: str, value: Any) -> TraceContext:
        self.metadata_json[key] = _safe_jsonable(value)
        return self

    def add_tag(self, tag: str) -> TraceContext:
        if tag and tag not in self.tags:
            self.tags.append(tag)
        return self

    def span(
        self,
        name: str,
        *,
        span_type: str = "function",
        parent_span_id: str | None = None,
        input: Any | None = None,
        model: str | None = None,
        tool_name: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> SpanContext:
        return SpanContext(
            self,
            name,
            span_type=span_type,
            parent_span_id=parent_span_id,
            input=input,
            model=model,
            tool_name=tool_name,
            metadata=metadata,
        )

    def to_payload(self, extra_redaction_keys: Iterable[str] | None = None) -> dict[str, Any]:
        return {
            "project_id": self._client.project_id,
            "external_trace_id": self.external_trace_id,
            "name": self.name,
            "status": self.status,
            "start_time": self.start_time,
            "end_time": self.end_time,
            "duration_ms": self.duration_ms,
            "input_data": redact_data(self.input_data, extra_keys=extra_redaction_keys),
            "output_data": redact_data(self.output_data, extra_keys=extra_redaction_keys),
            "error_type": self.error_type,
            "error_message": redact_data(self.error_message, extra_keys=extra_redaction_keys)
            if self.error_message
            else None,
            "error_traceback": redact_data(self.error_traceback, extra_keys=extra_redaction_keys)
            if self.error_traceback
            else None,
            "model_name": self.model_name,
            "metadata_json": redact_data(self.metadata_json, extra_keys=extra_redaction_keys),
            "tags": self.tags,
            "spans": [s.to_payload(extra_redaction_keys=extra_redaction_keys) for s in self._spans],
        }

    def __enter__(self) -> Self:
        self.start_time = _utcnow_iso()
        self._perf_start = time.perf_counter()
        self._outer_span_token = _ACTIVE_SPAN_ID.set(None)
        return self

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        exc_tb: TracebackType | None,
    ) -> bool:
        self.end_time = _utcnow_iso()
        self.duration_ms = round((time.perf_counter() - self._perf_start) * 1000.0, 3)
        if exc is not None:
            self.status = "timeout" if isinstance(exc, TimeoutError) else "error"
            self.error_type = type(exc).__name__
            self.error_message = str(exc)
            self.error_traceback = "".join(traceback.format_exception(exc_type, exc, exc_tb))
        elif self.status == "running":
            self.status = "success"

        if self._outer_span_token is not None:
            _ACTIVE_SPAN_ID.reset(self._outer_span_token)

        response = self._client.send_trace(self)
        if response and isinstance(response, dict):
            self.trace_id = response.get("trace_id")
        return False


class AgentTrace:
    """Client for sending traces and spans to an AgentTrace AI server."""

    def __init__(
        self,
        api_key: str,
        *,
        endpoint: str = "http://localhost:8000",
        project_id: str | None = None,
        timeout: float = 5.0,
        redaction_keys: Iterable[str] | None = None,
        fail_silently: bool = True,
        on_error: Callable[[Exception], None] | None = None,
        transport: Callable[[str, dict[str, str], bytes, float], dict[str, Any]] | None = None,
    ) -> None:
        self.api_key = api_key
        self.endpoint = endpoint.rstrip("/")
        self.project_id = project_id
        self.timeout = float(timeout)
        self.redaction_keys = list(redaction_keys or [])
        self.fail_silently = fail_silently
        self.on_error = on_error
        self._transport = transport or self._default_http_transport

    def trace(
        self,
        name: str,
        *,
        input: Any | None = None,
        model: str | None = None,
        metadata: dict[str, Any] | None = None,
        tags: list[str] | None = None,
        external_trace_id: str | None = None,
    ) -> TraceContext:
        return TraceContext(
            self,
            name,
            input=input,
            model=model,
            metadata=metadata,
            tags=tags,
            external_trace_id=external_trace_id,
        )

    @staticmethod
    def _default_http_transport(
        url: str,
        headers: dict[str, str],
        body: bytes,
        timeout: float,
    ) -> dict[str, Any]:
        req = urllib.request.Request(url, data=body, headers=headers, method="POST")
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw else {}

    def send_trace(self, trace: TraceContext) -> dict[str, Any] | None:
        url = f"{self.endpoint}/api/v1/traces/ingest"
        payload = trace.to_payload(extra_redaction_keys=self.redaction_keys)
        body = json.dumps(payload, default=str).encode("utf-8")
        headers = {
            "Content-Type": "application/json",
            "X-API-Key": self.api_key,
        }
        try:
            return self._transport(url, headers, body, self.timeout)
        except Exception as exc:
            if self.on_error:
                self.on_error(exc)
            else:
                logger.warning("AgentTrace ingestion failed: %s", exc)
            if not self.fail_silently:
                raise
            return None
