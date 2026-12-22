from __future__ import annotations

from typing import Any

from failtape.client import FailTape, SpanContext, TraceContext


class FailTapeLangChainCallback:
    """Zero-dependency LangChain-compatible callback handler for FailTape.

    Reuses the exact callback lifecycle (`on_chain_start`, `on_llm_start`,
    `on_tool_start`, `on_*_end`, `on_*_error`) into the unified FailTape trace schema.
    """

    def __init__(self, client: FailTape, *, trace_name: str = "langchain-agent") -> None:
        self.client = client
        self.trace_name = trace_name
        self._trace: TraceContext | None = None
        self._spans: dict[str, SpanContext] = {}

    def _key(self, run_id: Any) -> str:
        return str(run_id or "default")

    def on_chain_start(self, serialized: dict[str, Any], inputs: dict[str, Any], *, run_id: Any = None, **_kw: Any) -> None:
        if self._trace is None:
            name = serialized.get("name") or self.trace_name
            self._trace = self.client.trace(name, input=inputs, tags=["langchain"])
            self._trace.__enter__()
            return
        span = self._trace.span(serialized.get("name") or "chain", span_type="chain", input=inputs)
        span.__enter__()
        self._spans[self._key(run_id)] = span

    def on_chain_end(self, outputs: dict[str, Any], *, run_id: Any = None, **_kw: Any) -> None:
        span = self._spans.pop(self._key(run_id), None)
        if span is not None:
            span.set_output(outputs)
            span.__exit__(None, None, None)
        elif self._trace is not None:
            self._trace.set_output(outputs)
            self._trace.__exit__(None, None, None)
            self._trace = None

    def on_chain_error(self, error: BaseException, *, run_id: Any = None, **_kw: Any) -> None:
        span = self._spans.pop(self._key(run_id), None)
        if span is not None:
            span.__exit__(type(error), error, error.__traceback__)
        elif self._trace is not None:
            self._trace.__exit__(type(error), error, error.__traceback__)
            self._trace = None

    def on_llm_start(self, serialized: dict[str, Any], prompts: list[str], *, run_id: Any = None, **_kw: Any) -> None:
        if self._trace is None:
            return
        model = serialized.get("name") or "llm"
        span = self._trace.span(model, span_type="llm", model=model, input={"prompts": prompts})
        span.__enter__()
        self._spans[self._key(run_id)] = span

    def on_llm_end(self, response: Any, *, run_id: Any = None, **_kw: Any) -> None:
        span = self._spans.pop(self._key(run_id), None)
        if span is not None:
            span.set_output(repr(response)[:2000])
            span.__exit__(None, None, None)

    def on_llm_error(self, error: BaseException, *, run_id: Any = None, **_kw: Any) -> None:
        span = self._spans.pop(self._key(run_id), None)
        if span is not None:
            span.__exit__(type(error), error, error.__traceback__)

    def on_tool_start(self, serialized: dict[str, Any], input_str: str, *, run_id: Any = None, **_kw: Any) -> None:
        if self._trace is None:
            return
        tool_name = serialized.get("name") or "tool"
        span = self._trace.span(tool_name, span_type="tool", tool_name=tool_name, input=input_str)
        span.__enter__()
        self._spans[self._key(run_id)] = span

    def on_tool_end(self, output: str, *, run_id: Any = None, **_kw: Any) -> None:
        span = self._spans.pop(self._key(run_id), None)
        if span is not None:
            span.set_output(output)
            span.__exit__(None, None, None)

    def on_tool_error(self, error: BaseException, *, run_id: Any = None, **_kw: Any) -> None:
        span = self._spans.pop(self._key(run_id), None)
        if span is not None:
            span.__exit__(type(error), error, error.__traceback__)
