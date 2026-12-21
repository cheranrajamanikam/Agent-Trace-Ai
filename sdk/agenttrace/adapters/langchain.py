"""Duck-typed LangChain / LangGraph callback handler for AgentTrace AI.

Works without installing langchain as a hard dependency of the SDK.
Pass an instance in `callbacks=[AgentTraceLangChainCallback(client)]`.
"""

from __future__ import annotations

from typing import Any

from agenttrace.client import AgentTrace, SpanContext, TraceContext


class AgentTraceLangChainCallback:
    def __init__(self, client: AgentTrace, *, trace_name: str = "langchain-agent") -> None:
        self.client = client
        self.trace_name = trace_name
        self._active_traces: dict[str, TraceContext] = {}
        self._active_spans: dict[str, SpanContext] = {}

    def on_chain_start(self, serialized: dict[str, Any], inputs: dict[str, Any], *, run_id: Any, **kwargs: Any) -> None:
        rid = str(run_id)
        name = (serialized or {}).get("name") or self.trace_name
        trace = self.client.trace(name, input=inputs, tags=["langchain"])
        trace.__enter__()
        self._active_traces[rid] = trace

    def on_chain_end(self, outputs: dict[str, Any], *, run_id: Any, **kwargs: Any) -> None:
        trace = self._active_traces.pop(str(run_id), None)
        if trace:
            trace.set_output(outputs)
            trace.__exit__(None, None, None)

    def on_chain_error(self, error: BaseException, *, run_id: Any, **kwargs: Any) -> None:
        trace = self._active_traces.pop(str(run_id), None)
        if trace:
            trace.__exit__(type(error), error, error.__traceback__)

    def on_tool_start(self, serialized: dict[str, Any], input_str: str, *, run_id: Any, parent_run_id: Any = None, **kwargs: Any) -> None:
        trace = self._active_traces.get(str(parent_run_id)) or next(iter(self._active_traces.values()), None)
        if not trace:
            return
        name = (serialized or {}).get("name") or "langchain-tool"
        span = trace.span(name, span_type="tool", tool_name=name, input={"input": input_str})
        span.__enter__()
        self._active_spans[str(run_id)] = span

    def on_tool_end(self, output: Any, *, run_id: Any, **kwargs: Any) -> None:
        span = self._active_spans.pop(str(run_id), None)
        if span:
            span.set_output(output)
            span.__exit__(None, None, None)

    def on_tool_error(self, error: BaseException, *, run_id: Any, **kwargs: Any) -> None:
        span = self._active_spans.pop(str(run_id), None)
        if span:
            span.__exit__(type(error), error, error.__traceback__)
