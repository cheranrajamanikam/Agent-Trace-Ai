from __future__ import annotations

import contextlib
import contextvars
import socket
import time
import urllib.request
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from typing import Any

from failtape.budget import Budget
from failtape.contracts import ToolContractRegistry
from failtape.diff import structural_diff
from failtape.tape import Tape, TapeStep


class SideEffectBlockedError(RuntimeError):
    """Raised when code under offline FailTape replay attempts a real network call."""


class TapeMismatchError(AssertionError):
    """Raised when current agent code diverges from the recorded tape."""

    def __init__(
        self,
        message: str,
        *,
        step_index: int | None = None,
        expected: dict[str, Any] | None = None,
        actual: dict[str, Any] | None = None,
        diff: list[dict[str, Any]] | None = None,
    ) -> None:
        self.step_index = step_index
        self.expected = expected
        self.actual = actual
        self.diff = diff or []
        super().__init__(message)


_ACTIVE_PLAYER: contextvars.ContextVar[TapePlayer | None] = contextvars.ContextVar(
    "failtape_active_player", default=None
)


def get_active_player() -> TapePlayer | None:
    return _ACTIVE_PLAYER.get()


@contextlib.contextmanager
def block_network_access() -> Iterator[None]:
    """Block outbound sockets and urllib requests during offline replay."""
    orig_connect = socket.socket.connect
    orig_create_conn = socket.create_connection
    orig_urlopen = urllib.request.urlopen

    def _blocked_connect(self: Any, address: Any) -> Any:
        raise SideEffectBlockedError(
            f"Outbound socket connection to {address!r} blocked during offline FailTape replay."
        )

    def _blocked_create_conn(address: Any, *args: Any, **kwargs: Any) -> Any:
        raise SideEffectBlockedError(
            f"Outbound connection to {address!r} blocked during offline FailTape replay."
        )

    def _blocked_urlopen(url: Any, *args: Any, **kwargs: Any) -> Any:
        raise SideEffectBlockedError(
            f"Outbound HTTP request to {url!r} blocked during offline FailTape replay."
        )

    socket.socket.connect = _blocked_connect  # type: ignore[assignment]
    socket.create_connection = _blocked_create_conn  # type: ignore[assignment]
    urllib.request.urlopen = _blocked_urlopen  # type: ignore[assignment]
    try:
        yield
    finally:
        socket.socket.connect = orig_connect  # type: ignore[assignment]
        socket.create_connection = orig_create_conn  # type: ignore[assignment]
        urllib.request.urlopen = orig_urlopen  # type: ignore[assignment]


@dataclass
class RerunResult:
    passed: bool
    tape_id: str
    agent_name: str
    output: Any = None
    error: BaseException | None = None
    error_type: str | None = None
    error_message: str | None = None
    diff: list[dict[str, Any]] = field(default_factory=list)
    mismatch_step_index: int | None = None
    steps_replayed: int = 0
    steps_live: int = 0
    steps_expected: int = 0
    duration_ms: float = 0.0
    cost_usd: float = 0.0
    recorded_steps: list[dict[str, Any]] = field(default_factory=list)
    executed_steps: list[dict[str, Any]] = field(default_factory=list)
    fork_step_index: int | None = None
    allow_live_after_fork: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "passed": self.passed,
            "tape_id": self.tape_id,
            "agent_name": self.agent_name,
            "output": self.output,
            "error_type": self.error_type,
            "error_message": self.error_message,
            "diff": self.diff,
            "mismatch_step_index": self.mismatch_step_index,
            "steps_replayed": self.steps_replayed,
            "steps_live": self.steps_live,
            "steps_expected": self.steps_expected,
            "duration_ms": round(self.duration_ms, 3),
            "cost_usd": round(self.cost_usd, 6),
            "fork_step_index": self.fork_step_index,
            "allow_live_after_fork": self.allow_live_after_fork,
            "executed_steps": self.executed_steps,
        }


class TapePlayer:
    """Replays recorded model/tool responses against current Python agent code."""

    def __init__(
        self,
        tape: Tape,
        *,
        strict_args: bool = True,
        require_all_steps: bool = True,
        fork_step_index: int | None = None,
        fork_override_response: Any = None,
        has_fork_override: bool = False,
        allow_live_after_fork: bool = False,
        step_overrides: dict[int, Any] | None = None,
        budget: Budget | None = None,
        contracts: ToolContractRegistry | None = None,
    ) -> None:
        self.tape = tape
        self.strict_args = strict_args
        self.require_all_steps = require_all_steps
        self.fork_step_index = fork_step_index
        self.fork_override_response = fork_override_response
        self.has_fork_override = has_fork_override
        self.allow_live_after_fork = allow_live_after_fork
        self.step_overrides = dict(step_overrides or {})
        self.budget = budget
        self.contracts = contracts

        self._cursor = 0
        self.steps_replayed = 0
        self.steps_live = 0
        self.cost_usd = 0.0
        self.executed_steps: list[dict[str, Any]] = []

    def call(
        self,
        kind: str,
        name: str,
        request: Any,
        live_fn: Callable[[], Any] | None = None,
    ) -> Any:
        if self.budget is not None:
            self.budget.check_step(kind, name, request)
        if self.contracts is not None and kind == "tool":
            self.contracts.check_input(name, request, raise_on_error=True)

        idx = self._cursor
        self._cursor += 1

        # Fork mode: beyond fork_step_index, live calls run ONLY with explicit consent
        if self.fork_step_index is not None and idx > self.fork_step_index:
            if not self.allow_live_after_fork:
                if idx < len(self.tape.steps):
                    step = self.tape.steps[idx]
                    return self._replay_step(idx, kind, name, request, step)
                raise TapeMismatchError(
                    f"Unexpected call after fork point at step {idx}: {kind}:{name}. "
                    "Set allow_live_after_fork=True to explicitly authorize live calls.",
                    step_index=idx,
                    actual={"kind": kind, "name": name, "request": request},
                )
            if live_fn is None:
                raise SideEffectBlockedError(
                    f"Live execution authorized at step {idx}, but no live_fn was provided for {kind}:{name}."
                )
            t0 = time.perf_counter()
            val = live_fn()
            dur = (time.perf_counter() - t0) * 1000.0
            self.steps_live += 1
            if self.contracts is not None and kind == "tool":
                self.contracts.check_output(name, val, raise_on_error=True)
            self.executed_steps.append(
                {
                    "index": idx,
                    "kind": kind,
                    "name": name,
                    "request": request,
                    "response": val,
                    "source": "live_after_fork",
                    "duration_ms": round(dur, 3),
                }
            )
            return val

        # Explicit fork override at exact fork step
        if self.fork_step_index is not None and idx == self.fork_step_index and self.has_fork_override:
            self.steps_replayed += 1
            val = self.fork_override_response
            self.executed_steps.append(
                {
                    "index": idx,
                    "kind": kind,
                    "name": name,
                    "request": request,
                    "response": val,
                    "source": "fork_override",
                    "duration_ms": 0.0,
                }
            )
            return val

        # Explicit per-step override
        if idx in self.step_overrides:
            self.steps_replayed += 1
            val = self.step_overrides[idx]
            self.executed_steps.append(
                {
                    "index": idx,
                    "kind": kind,
                    "name": name,
                    "request": request,
                    "response": val,
                    "source": "step_override",
                    "duration_ms": 0.0,
                }
            )
            return val

        if idx >= len(self.tape.steps):
            raise TapeMismatchError(
                f"Unexpected call at step {idx}: {kind}:{name} (tape only has {len(self.tape.steps)} steps).",
                step_index=idx,
                expected=None,
                actual={"kind": kind, "name": name, "request": request},
                diff=[{"path": f"$.steps[{idx}]", "change_type": "unexpected_call", "actual": f"{kind}:{name}"}],
            )

        return self._replay_step(idx, kind, name, request, self.tape.steps[idx])

    def _replay_step(self, idx: int, kind: str, name: str, request: Any, step: TapeStep) -> Any:
        if step.kind != kind or step.name != name:
            diff = [
                {
                    "path": f"$.steps[{idx}].target",
                    "change_type": "changed",
                    "expected": f"{step.kind}:{step.name}",
                    "actual": f"{kind}:{name}",
                }
            ]
            raise TapeMismatchError(
                f"Step {idx} mismatch: expected {step.kind}:{step.name}, got {kind}:{name}.",
                step_index=idx,
                expected={"kind": step.kind, "name": step.name, "request": step.request},
                actual={"kind": kind, "name": name, "request": request},
                diff=diff,
            )

        if self.strict_args:
            arg_diff = structural_diff(step.request, request, prefix=f"$.steps[{idx}].request")
            if arg_diff:
                raise TapeMismatchError(
                    f"Step {idx} ({kind}:{name}) request arguments diverged at {arg_diff[0]['path']}.",
                    step_index=idx,
                    expected={"kind": step.kind, "name": step.name, "request": step.request},
                    actual={"kind": kind, "name": name, "request": request},
                    diff=arg_diff,
                )

        self.steps_replayed += 1
        self.cost_usd += float(step.cost_usd or 0.0)
        self.executed_steps.append(
            {
                "index": idx,
                "kind": kind,
                "name": name,
                "request": request,
                "response": step.response,
                "error_type": step.error_type,
                "error_message": step.error_message,
                "source": "tape",
                "duration_ms": step.duration_ms,
            }
        )
        if step.error_type:
            raise RuntimeError(f"Replayed error {step.error_type}: {step.error_message or ''}")
        if self.contracts is not None and kind == "tool":
            self.contracts.check_output(name, step.response, raise_on_error=True)
        return step.response

    def verify_complete(self) -> None:
        if self.require_all_steps and self.fork_step_index is None and self._cursor < len(self.tape.steps):
            missing = self.tape.steps[self._cursor]
            raise TapeMismatchError(
                f"Agent stopped early at step {self._cursor}; tape expected {missing.kind}:{missing.name}.",
                step_index=self._cursor,
                expected={"kind": missing.kind, "name": missing.name, "request": missing.request},
                actual=None,
                diff=[
                    {
                        "path": f"$.steps[{self._cursor}]",
                        "change_type": "missing_call",
                        "expected": f"{missing.kind}:{missing.name}",
                    }
                ],
            )


def rerun_with_tape(
    agent_fn: Callable[[TapePlayer], Any],
    tape: Tape,
    *,
    strict_args: bool = True,
    require_all_steps: bool = True,
    block_network: bool = True,
    fork_step_index: int | None = None,
    fork_override_response: Any = None,
    has_fork_override: bool = False,
    allow_live_after_fork: bool = False,
    step_overrides: dict[int, Any] | None = None,
    budget: Budget | None = None,
    contracts: ToolContractRegistry | None = None,
) -> RerunResult:
    """Execute current Python agent code offline against a recorded Tape."""
    if allow_live_after_fork and fork_step_index is None:
        raise ValueError("allow_live_after_fork requires an explicit fork_step_index.")

    player = TapePlayer(
        tape,
        strict_args=strict_args,
        require_all_steps=require_all_steps,
        fork_step_index=fork_step_index,
        fork_override_response=fork_override_response,
        has_fork_override=has_fork_override,
        allow_live_after_fork=allow_live_after_fork,
        step_overrides=step_overrides,
        budget=budget,
        contracts=contracts,
    )

    should_block = block_network and not allow_live_after_fork
    ctx = block_network_access() if should_block else contextlib.nullcontext()
    token = _ACTIVE_PLAYER.set(player)
    t0 = time.perf_counter()
    output: Any = None
    err: BaseException | None = None
    diff: list[dict[str, Any]] = []
    mismatch_idx: int | None = None
    passed = False

    try:
        with ctx:
            output = agent_fn(player)
            player.verify_complete()
        passed = True
    except TapeMismatchError as exc:
        err = exc
        diff = exc.diff
        mismatch_idx = exc.step_index
    except Exception as exc:  # noqa: BLE001
        err = exc
    finally:
        _ACTIVE_PLAYER.reset(token)

    dur = (time.perf_counter() - t0) * 1000.0
    return RerunResult(
        passed=passed,
        tape_id=tape.tape_id,
        agent_name=tape.agent_name,
        output=output,
        error=err,
        error_type=type(err).__name__ if err else None,
        error_message=str(err) if err else None,
        diff=diff,
        mismatch_step_index=mismatch_idx,
        steps_replayed=player.steps_replayed,
        steps_live=player.steps_live,
        steps_expected=len(tape.steps),
        duration_ms=dur,
        cost_usd=player.cost_usd,
        recorded_steps=[s.to_dict(redact=True) for s in tape.steps],
        executed_steps=player.executed_steps,
        fork_step_index=fork_step_index,
        allow_live_after_fork=allow_live_after_fork,
    )
