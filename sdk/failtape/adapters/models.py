from __future__ import annotations

from collections.abc import Callable
from typing import Any

from failtape.budget import Budget
from failtape.contracts import ToolContractRegistry
from failtape.rerun import get_active_player
from failtape.tape import TapeRecorder


def wrap_model_call(
    model_name: str,
    fn: Callable[[Any], Any],
    *,
    recorder: TapeRecorder | None = None,
    budget: Budget | None = None,
    cost_fn: Callable[[Any, Any], float] | None = None,
) -> Callable[[Any], Any]:
    """Wrap any LLM/model call into the unified FailTape record-and-replay contract."""

    def _wrapped(request: Any) -> Any:
        player = get_active_player()
        if player is not None:
            return player.call("model", model_name, request, live_fn=lambda: fn(request))
        if budget is not None:
            budget.check_step("model", model_name, request)
        if recorder is not None:
            res = recorder.call("model", model_name, request, lambda: fn(request))
            if cost_fn and recorder.tape.steps:
                recorder.tape.steps[-1].cost_usd = float(cost_fn(request, res))
            return res
        return fn(request)

    return _wrapped


def wrap_tool_call(
    tool_name: str,
    fn: Callable[[Any], Any],
    *,
    recorder: TapeRecorder | None = None,
    budget: Budget | None = None,
    contracts: ToolContractRegistry | None = None,
) -> Callable[[Any], Any]:
    """Wrap any tool call with contract validation, Loop Breaker, and record/replay."""

    def _wrapped(request: Any) -> Any:
        if contracts is not None:
            contracts.check_input(tool_name, request, raise_on_error=True)
        player = get_active_player()
        if player is not None:
            return player.call("tool", tool_name, request, live_fn=lambda: fn(request))
        if budget is not None:
            budget.check_step("tool", tool_name, request)
        if recorder is not None:
            result = recorder.call("tool", tool_name, request, lambda: fn(request))
        else:
            result = fn(request)
        if contracts is not None:
            contracts.check_output(tool_name, result, raise_on_error=True)
        return result

    return _wrapped
