from __future__ import annotations

from collections.abc import Callable
from typing import Any

from failtape.client import FailTape
from failtape.tape import Tape, TapeRecorder


class FailTapeLangGraphAdapter:
    """Auto Capture adapter for LangGraph compiled graphs (or any runnable with `.invoke()`).

    Works without importing `langgraph` directly so core FailTape remains dependency-free.
    Install `failtape[langgraph]` when using LangGraph graphs.
    """

    def __init__(
        self,
        agent_name: str = "langgraph-agent",
        *,
        client: FailTape | None = None,
        extra_redaction_keys: list[str] | None = None,
    ) -> None:
        self.agent_name = agent_name
        self.client = client
        self.extra_redaction_keys = extra_redaction_keys or []
        self.last_tape: Tape | None = None

    def invoke(self, graph: Any, state: Any, config: dict[str, Any] | None = None) -> tuple[Any, Tape]:
        """Run `graph.invoke(state, config)` and record inputs, output, errors, and node steps."""
        recorder = TapeRecorder(
            self.agent_name,
            input=state,
            metadata={"framework": "langgraph"},
            extra_redaction_keys=self.extra_redaction_keys,
        )
        try:
            if hasattr(graph, "stream") and callable(graph.stream):
                final_state = state
                for chunk in graph.stream(state, config) if config else graph.stream(state):
                    if isinstance(chunk, dict):
                        for node_name, node_out in chunk.items():
                            recorder.record_step("tool", str(node_name), final_state, node_out)
                            if isinstance(final_state, dict) and isinstance(node_out, dict):
                                final_state = {**final_state, **node_out}
                            else:
                                final_state = node_out
                result = final_state
            else:
                result = recorder.call(
                    "model",
                    f"{self.agent_name}.invoke",
                    state,
                    lambda: graph.invoke(state, config) if config else graph.invoke(state),
                )
            tape = recorder.finish(output=result, status="success")
        except Exception as exc:
            tape = recorder.finish(status="error", error=exc)
            self.last_tape = tape
            if self.client is not None:
                self.client.upload_tape(tape)
            raise

        self.last_tape = tape
        if self.client is not None:
            self.client.upload_tape(tape)
        return result, tape


def wrap_langgraph_node(
    node_name: str,
    fn: Callable[[dict[str, Any]], dict[str, Any]],
    *,
    recorder: TapeRecorder,
) -> Callable[[dict[str, Any]], dict[str, Any]]:
    """Wrap a LangGraph node function so every state transition is captured to the Tape."""

    def _wrapped(state: dict[str, Any]) -> dict[str, Any]:
        return recorder.call("tool", node_name, state, lambda: fn(state))

    return _wrapped
