from __future__ import annotations

import contextvars
import json
import logging
import queue
import threading
import time
import traceback
import urllib.error
import urllib.request
import uuid
from collections.abc import Callable, Iterable
from datetime import UTC, datetime
from types import TracebackType
from typing import Any, Self

from failtape.redaction import redact_data
from failtape.tape import Tape

logger = logging.getLogger("failtape")

_ACTIVE_SPAN_ID: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "failtape_active_span_id", default=None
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

    def set_input(self, value: Any) -> Self:
        self.input_data = _safe_jsonable(value)
        return self

    def set_output(self, value: Any) -> Self:
        self.output_data = _safe_jsonable(value)
        return self

    def set_tokens(self, *, tokens_in: int | None = None, tokens_out: int | None = None) -> Self:
        if tokens_in is not None:
            self.tokens_in = int(tokens_in)
        if tokens_out is not None:
            self.tokens_out = int(tokens_out)
        return self

    def set_metadata(self, key: str, value: Any) -> Self:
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
        client: FailTape,
        name: str,
        *,
        input: Any | None = None,
        model: str | None = None,
        agent_name: str | None = None,
        agent_version: str | None = None,
        session_id: str | None = None,
        idempotency_key: str | None = None,
        metadata: dict[str, Any] | None = None,
        tags: list[str] | None = None,
        external_trace_id: str | None = None,
    ) -> None:
        self._client = client
        self.external_trace_id = external_trace_id or str(uuid.uuid4())
        self.idempotency_key = idempotency_key or self.external_trace_id
        self.agent_name = agent_name or name
        self.agent_version = agent_version
        self.session_id = session_id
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

    def set_input(self, value: Any) -> Self:
        self.input_data = _safe_jsonable(value)
        return self

    def set_output(self, value: Any) -> Self:
        self.output_data = _safe_jsonable(value)
        return self

    def set_metadata(self, key: str, value: Any) -> Self:
        self.metadata_json[key] = _safe_jsonable(value)
        return self

    def add_tag(self, tag: str) -> Self:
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
            "idempotency_key": self.idempotency_key,
            "agent_name": self.agent_name,
            "agent_version": self.agent_version,
            "session_id": self.session_id,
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


class FailTape:
    """Zero-dependency client for sending traces and FailTape recordings."""

    def __init__(
        self,
        api_key: str,
        *,
        endpoint: str = "http://localhost:8000",
        project_id: str | None = None,
        timeout: float = 5.0,
        max_retries: int = 2,
        retry_backoff_seconds: float = 0.25,
        async_mode: bool = False,
        batch_size: int = 10,
        max_queue_size: int = 200,
        compress_zstd: bool = False,
        redaction_keys: Iterable[str] | None = None,
        fail_silently: bool = True,
        on_error: Callable[[Exception], None] | None = None,
        transport: Callable[[str, dict[str, str], bytes, float], dict[str, Any]] | None = None,
    ) -> None:
        self.api_key = api_key
        self.endpoint = endpoint.rstrip("/")
        self.project_id = project_id
        self.timeout = float(timeout)
        self.max_retries = max(0, int(max_retries))
        self.retry_backoff_seconds = float(retry_backoff_seconds)
        self.async_mode = bool(async_mode)
        self.batch_size = max(1, int(batch_size))
        self.max_queue_size = max(1, int(max_queue_size))
        self.compress_zstd = bool(compress_zstd)
        self.redaction_keys = list(redaction_keys or [])
        self.fail_silently = fail_silently
        self.on_error = on_error
        self._transport = transport or self._default_http_transport

        self.sent_count = 0
        self.dropped_count = 0
        self.retry_count = 0
        self._queue: queue.Queue[dict[str, Any]] = queue.Queue(maxsize=self.max_queue_size)
        self._stop_event = threading.Event()
        self._worker: threading.Thread | None = None
        if self.async_mode:
            self._worker = threading.Thread(target=self._worker_loop, daemon=True)
            self._worker.start()

    @property
    def stats(self) -> dict[str, int]:
        return {
            "sent_count": self.sent_count,
            "dropped_count": self.dropped_count,
            "retry_count": self.retry_count,
            "queued_count": self._queue.qsize(),
        }

    def trace(
        self,
        name: str,
        *,
        input: Any | None = None,
        model: str | None = None,
        agent_name: str | None = None,
        agent_version: str | None = None,
        session_id: str | None = None,
        idempotency_key: str | None = None,
        metadata: dict[str, Any] | None = None,
        tags: list[str] | None = None,
        external_trace_id: str | None = None,
    ) -> TraceContext:
        return TraceContext(
            self,
            name,
            input=input,
            model=model,
            agent_name=agent_name,
            agent_version=agent_version,
            session_id=session_id,
            idempotency_key=idempotency_key,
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

    def _encode_body(self, payload: Any) -> tuple[bytes, dict[str, str]]:
        body = json.dumps(payload, default=str).encode("utf-8")
        headers = {"Content-Type": "application/json", "X-API-Key": self.api_key}
        if self.compress_zstd:
            try:
                import zstandard as zstd  # type: ignore[import-not-found]

                body = zstd.ZstdCompressor(level=3).compress(body)
                headers["Content-Encoding"] = "zstd"
            except ImportError:
                pass
        return body, headers

    def _deliver_with_retry(self, url: str, payload: Any) -> dict[str, Any] | None:
        body, headers = self._encode_body(payload)
        last_exc: Exception | None = None
        for attempt in range(self.max_retries + 1):
            try:
                resp = self._transport(url, headers, body, self.timeout)
                self.sent_count += len(payload) if isinstance(payload, list) else 1
                return resp
            except Exception as exc:  # noqa: BLE001
                last_exc = exc
                if attempt < self.max_retries:
                    self.retry_count += 1
                    time.sleep(self.retry_backoff_seconds * (2**attempt))
        if last_exc is not None:
            if self.on_error:
                self.on_error(last_exc)
            else:
                logger.warning("FailTape ingestion failed after retries: %s", last_exc)
            if not self.fail_silently and not self.async_mode:
                raise last_exc
        return None

    def _worker_loop(self) -> None:
        while not self._stop_event.is_set() or not self._queue.empty():
            batch: list[dict[str, Any]] = []
            try:
                first = self._queue.get(timeout=0.1)
                batch.append(first)
                while len(batch) < self.batch_size:
                    try:
                        batch.append(self._queue.get_nowait())
                    except queue.Empty:
                        break
            except queue.Empty:
                continue
            try:
                self._deliver_with_retry(f"{self.endpoint}/api/v1/traces/ingest/batch", batch)
            except Exception as exc:  # noqa: BLE001
                logger.warning("FailTape background worker suppressed error: %s", exc)

    def flush(self, timeout: float = 5.0) -> None:
        if not self.async_mode:
            return
        deadline = time.monotonic() + timeout
        while not self._queue.empty() and time.monotonic() < deadline:
            time.sleep(0.05)

    def close(self) -> None:
        if not self.async_mode:
            return
        self._stop_event.set()
        if self._worker and self._worker.is_alive():
            self._worker.join(timeout=5.0)

    def send_trace(self, trace: TraceContext) -> dict[str, Any] | None:
        payload = trace.to_payload(extra_redaction_keys=self.redaction_keys)
        if self.async_mode:
            try:
                self._queue.put_nowait(payload)
                return {"queued": True}
            except queue.Full:
                self.dropped_count += 1
                logger.warning("FailTape bounded queue full (%s); dropped trace.", self.max_queue_size)
                return None
        return self._deliver_with_retry(f"{self.endpoint}/api/v1/traces/ingest", payload)

    def upload_tape(self, tape: Tape, *, trace_id: str | None = None) -> dict[str, Any] | None:
        payload = {
            "project_id": self.project_id,
            "trace_id": trace_id,
            "tape": tape.to_dict(redact=True, extra_keys=self.redaction_keys),
        }
        return self._deliver_with_retry(f"{self.endpoint}/api/v1/tapes/ingest", payload)


# Backwards-compatible alias
AgentTrace = FailTape
