from __future__ import annotations

import hashlib
import json
import time
import uuid
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from failtape.redaction import redact_data

TAPE_SCHEMA_VERSION = "1.0"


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


def canonical_request_hash(kind: str, name: str, request: Any) -> str:
    payload = json.dumps(
        {"kind": kind, "name": name, "request": _safe_jsonable(request)},
        sort_keys=True,
        separators=(",", ":"),
        default=str,
    ).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


@dataclass
class TapeStep:
    index: int
    kind: str  # "model" | "tool" | "function"
    name: str
    request: Any
    response: Any = None
    error_type: str | None = None
    error_message: str | None = None
    duration_ms: float = 0.0
    tokens_in: int | None = None
    tokens_out: int | None = None
    cost_usd: float | None = None
    timestamp: str = field(default_factory=_utcnow_iso)
    metadata: dict[str, Any] = field(default_factory=dict)
    request_hash: str = ""

    def __post_init__(self) -> None:
        if not self.request_hash:
            self.request_hash = canonical_request_hash(self.kind, self.name, self.request)

    def to_dict(self, *, redact: bool = True, extra_keys: Iterable[str] | None = None) -> dict[str, Any]:
        req = _safe_jsonable(self.request)
        resp = _safe_jsonable(self.response)
        err = self.error_message
        meta = _safe_jsonable(self.metadata)
        if redact:
            req = redact_data(req, extra_keys=extra_keys)
            resp = redact_data(resp, extra_keys=extra_keys)
            err = redact_data(err, extra_keys=extra_keys) if err else None
            meta = redact_data(meta, extra_keys=extra_keys)
        return {
            "index": self.index,
            "kind": self.kind,
            "name": self.name,
            "request": req,
            "response": resp,
            "error_type": self.error_type,
            "error_message": err,
            "duration_ms": round(float(self.duration_ms), 3),
            "tokens_in": self.tokens_in,
            "tokens_out": self.tokens_out,
            "cost_usd": self.cost_usd,
            "timestamp": self.timestamp,
            "metadata": meta,
            "request_hash": self.request_hash,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> TapeStep:
        return cls(
            index=int(data["index"]),
            kind=str(data.get("kind", "tool")),
            name=str(data["name"]),
            request=data.get("request"),
            response=data.get("response"),
            error_type=data.get("error_type"),
            error_message=data.get("error_message"),
            duration_ms=float(data.get("duration_ms") or 0.0),
            tokens_in=data.get("tokens_in"),
            tokens_out=data.get("tokens_out"),
            cost_usd=data.get("cost_usd"),
            timestamp=str(data.get("timestamp") or _utcnow_iso()),
            metadata=dict(data.get("metadata") or {}),
            request_hash=str(data.get("request_hash") or ""),
        )


@dataclass
class Tape:
    agent_name: str
    input_data: Any = None
    output_data: Any = None
    status: str = "success"
    error_type: str | None = None
    error_message: str | None = None
    steps: list[TapeStep] = field(default_factory=list)
    tape_id: str = field(default_factory=lambda: str(uuid.uuid4()))
    schema_version: str = TAPE_SCHEMA_VERSION
    created_at: str = field(default_factory=_utcnow_iso)
    metadata: dict[str, Any] = field(default_factory=dict)
    parent_tape_id: str | None = None
    fork_step_index: int | None = None

    @property
    def total_duration_ms(self) -> float:
        return round(sum(s.duration_ms for s in self.steps), 3)

    @property
    def total_tokens(self) -> int:
        return sum((s.tokens_in or 0) + (s.tokens_out or 0) for s in self.steps)

    @property
    def total_cost_usd(self) -> float:
        return round(sum(float(s.cost_usd or 0.0) for s in self.steps), 6)

    def digest(self) -> str:
        raw = json.dumps(self.to_dict(redact=False), sort_keys=True, separators=(",", ":"), default=str)
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()

    def to_dict(self, *, redact: bool = True, extra_keys: Iterable[str] | None = None) -> dict[str, Any]:
        inp = _safe_jsonable(self.input_data)
        out = _safe_jsonable(self.output_data)
        err = self.error_message
        meta = _safe_jsonable(self.metadata)
        if redact:
            inp = redact_data(inp, extra_keys=extra_keys)
            out = redact_data(out, extra_keys=extra_keys)
            err = redact_data(err, extra_keys=extra_keys) if err else None
            meta = redact_data(meta, extra_keys=extra_keys)
        return {
            "schema_version": self.schema_version,
            "tape_id": self.tape_id,
            "agent_name": self.agent_name,
            "status": self.status,
            "input": inp,
            "output": out,
            "error_type": self.error_type,
            "error_message": err,
            "created_at": self.created_at,
            "parent_tape_id": self.parent_tape_id,
            "fork_step_index": self.fork_step_index,
            "total_duration_ms": self.total_duration_ms,
            "total_tokens": self.total_tokens,
            "total_cost_usd": self.total_cost_usd,
            "metadata": meta,
            "steps": [s.to_dict(redact=redact, extra_keys=extra_keys) for s in self.steps],
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Tape:
        steps = [TapeStep.from_dict(s) for s in data.get("steps", [])]
        return cls(
            tape_id=str(data.get("tape_id") or uuid.uuid4()),
            schema_version=str(data.get("schema_version") or TAPE_SCHEMA_VERSION),
            agent_name=str(data.get("agent_name") or "agent"),
            status=str(data.get("status") or "success"),
            input_data=data.get("input"),
            output_data=data.get("output"),
            error_type=data.get("error_type"),
            error_message=data.get("error_message"),
            created_at=str(data.get("created_at") or _utcnow_iso()),
            metadata=dict(data.get("metadata") or {}),
            parent_tape_id=data.get("parent_tape_id"),
            fork_step_index=data.get("fork_step_index"),
            steps=steps,
        )

    def save(
        self,
        path: str | Path,
        *,
        compress: bool | None = None,
        extra_redaction_keys: Iterable[str] | None = None,
    ) -> Path:
        target = Path(path)
        target.parent.mkdir(parents=True, exist_ok=True)
        payload_bytes = json.dumps(
            self.to_dict(redact=True, extra_keys=extra_redaction_keys),
            indent=2,
            sort_keys=False,
            default=str,
        ).encode("utf-8")
        use_zstd = compress if compress is not None else target.suffix == ".zst"
        if use_zstd:
            try:
                import zstandard as zstd  # type: ignore[import-not-found]
            except ImportError as exc:
                raise RuntimeError(
                    "zstandard is not installed. Install `failtape[compress]` or save as .json."
                ) from exc
            cctx = zstd.ZstdCompressor(level=3)
            target.write_bytes(cctx.compress(payload_bytes))
        else:
            target.write_bytes(payload_bytes)
        return target

    @classmethod
    def load(cls, path: str | Path) -> Tape:
        source = Path(path)
        raw = source.read_bytes()
        if source.suffix == ".zst" or raw[:4] == b"\x28\xb5\x2f\xfd":
            try:
                import zstandard as zstd  # type: ignore[import-not-found]
            except ImportError as exc:
                raise RuntimeError(
                    "zstandard is required to load .zst tapes. Install `failtape[compress]`."
                ) from exc
            raw = zstd.ZstdDecompressor().decompress(raw)
        return cls.from_dict(json.loads(raw.decode("utf-8")))

    def to_trace_payload(self, *, project_id: str | None = None) -> dict[str, Any]:
        """Convert a recorded Tape into the unified FailTape / AgentTrace trace ingest schema."""
        spans: list[dict[str, Any]] = []
        primary_model: str | None = None
        for step in self.steps:
            if step.kind == "model" and not primary_model:
                primary_model = step.name
            spans.append(
                {
                    "id": f"{self.tape_id}:step:{step.index}",
                    "name": step.name,
                    "span_type": "llm" if step.kind == "model" else step.kind,
                    "status": "error" if step.error_type else "success",
                    "start_time": step.timestamp,
                    "duration_ms": step.duration_ms,
                    "input_data": redact_data(step.request),
                    "output_data": redact_data(step.response),
                    "error_type": step.error_type,
                    "error_message": redact_data(step.error_message) if step.error_message else None,
                    "model_name": step.name if step.kind == "model" else None,
                    "tool_name": step.name if step.kind == "tool" else None,
                    "tokens_in": step.tokens_in,
                    "tokens_out": step.tokens_out,
                    "metadata_json": {**step.metadata, "tape_step_index": step.index},
                }
            )
        return {
            "project_id": project_id,
            "external_trace_id": self.tape_id,
            "idempotency_key": f"tape:{self.tape_id}",
            "agent_name": self.agent_name,
            "name": self.agent_name,
            "status": self.status,
            "start_time": self.created_at,
            "duration_ms": self.total_duration_ms,
            "input_data": redact_data(self.input_data),
            "output_data": redact_data(self.output_data),
            "error_type": self.error_type,
            "error_message": redact_data(self.error_message) if self.error_message else None,
            "model_name": primary_model,
            "total_tokens": self.total_tokens or None,
            "metadata_json": {**self.metadata, "tape_id": self.tape_id, "schema_version": self.schema_version},
            "tags": ["tape"],
            "spans": spans,
        }


class TapeRecorder:
    """Records every model/tool call request and response into a redacted Tape."""

    def __init__(
        self,
        agent_name: str,
        *,
        input: Any = None,
        metadata: dict[str, Any] | None = None,
        extra_redaction_keys: Iterable[str] | None = None,
    ) -> None:
        self.extra_redaction_keys = list(extra_redaction_keys or [])
        self.tape = Tape(
            agent_name=agent_name,
            input_data=redact_data(_safe_jsonable(input), extra_keys=self.extra_redaction_keys),
            metadata=redact_data(_safe_jsonable(metadata or {}), extra_keys=self.extra_redaction_keys),
        )

    def call(
        self,
        kind: str,
        name: str,
        request: Any,
        fn: Callable[[], Any],
        *,
        tokens_in: int | None = None,
        tokens_out: int | None = None,
        cost_usd: float | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> Any:
        start = time.perf_counter()
        redacted_req = redact_data(_safe_jsonable(request), extra_keys=self.extra_redaction_keys)
        try:
            result = fn()
        except Exception as exc:
            dur = (time.perf_counter() - start) * 1000.0
            self.tape.steps.append(
                TapeStep(
                    index=len(self.tape.steps),
                    kind=kind,
                    name=name,
                    request=redacted_req,
                    response=None,
                    error_type=type(exc).__name__,
                    error_message=redact_data(str(exc), extra_keys=self.extra_redaction_keys),
                    duration_ms=dur,
                    tokens_in=tokens_in,
                    tokens_out=tokens_out,
                    cost_usd=cost_usd,
                    metadata=redact_data(_safe_jsonable(metadata or {}), extra_keys=self.extra_redaction_keys),
                )
            )
            raise
        dur = (time.perf_counter() - start) * 1000.0
        self.tape.steps.append(
            TapeStep(
                index=len(self.tape.steps),
                kind=kind,
                name=name,
                request=redacted_req,
                response=redact_data(_safe_jsonable(result), extra_keys=self.extra_redaction_keys),
                duration_ms=dur,
                tokens_in=tokens_in,
                tokens_out=tokens_out,
                cost_usd=cost_usd,
                metadata=redact_data(_safe_jsonable(metadata or {}), extra_keys=self.extra_redaction_keys),
            )
        )
        return result

    def record_step(
        self,
        kind: str,
        name: str,
        request: Any,
        response: Any = None,
        *,
        error_type: str | None = None,
        error_message: str | None = None,
        duration_ms: float = 0.0,
        tokens_in: int | None = None,
        tokens_out: int | None = None,
        cost_usd: float | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> TapeStep:
        step = TapeStep(
            index=len(self.tape.steps),
            kind=kind,
            name=name,
            request=redact_data(_safe_jsonable(request), extra_keys=self.extra_redaction_keys),
            response=redact_data(_safe_jsonable(response), extra_keys=self.extra_redaction_keys),
            error_type=error_type,
            error_message=redact_data(error_message, extra_keys=self.extra_redaction_keys)
            if error_message
            else None,
            duration_ms=duration_ms,
            tokens_in=tokens_in,
            tokens_out=tokens_out,
            cost_usd=cost_usd,
            metadata=redact_data(_safe_jsonable(metadata or {}), extra_keys=self.extra_redaction_keys),
        )
        self.tape.steps.append(step)
        return step

    def finish(
        self,
        *,
        output: Any = None,
        status: str = "success",
        error: BaseException | None = None,
    ) -> Tape:
        self.tape.output_data = redact_data(_safe_jsonable(output), extra_keys=self.extra_redaction_keys)
        if error is not None:
            self.tape.status = "timeout" if isinstance(error, TimeoutError) else "error"
            self.tape.error_type = type(error).__name__
            self.tape.error_message = redact_data(str(error), extra_keys=self.extra_redaction_keys)
        else:
            self.tape.status = status
        return self.tape
