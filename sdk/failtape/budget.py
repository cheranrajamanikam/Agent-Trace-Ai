from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from typing import Any


class BudgetExceededError(RuntimeError):
    """Raised by Loop Breaker when step, repeat-call, or cost budget is exceeded."""

    def __init__(self, reason: str, observed: Any, limit: Any) -> None:
        self.reason = reason
        self.observed = observed
        self.limit = limit
        super().__init__(f"Loop Breaker triggered ({reason}): observed={observed}, limit={limit}")


@dataclass
class Budget:
    """Enforces step, repeated-tool-call, and USD cost budgets during agent execution."""

    max_steps: int | None = 25
    max_repeated_calls: int | None = 3
    max_cost_usd: float | None = 1.0
    steps_used: int = 0
    cost_used_usd: float = 0.0
    _call_counts: dict[str, int] = field(default_factory=dict)

    def check_step(
        self,
        kind: str,
        name: str,
        request: Any = None,
        *,
        cost_usd: float = 0.0,
    ) -> None:
        next_steps = self.steps_used + 1
        if self.max_steps is not None and next_steps > self.max_steps:
            raise BudgetExceededError("max_steps", next_steps, self.max_steps)

        sig_raw = json.dumps({"k": kind, "n": name, "r": request}, sort_keys=True, default=str)
        sig = hashlib.sha256(sig_raw.encode("utf-8")).hexdigest()[:16]
        next_repeats = self._call_counts.get(sig, 0) + 1
        if self.max_repeated_calls is not None and next_repeats > self.max_repeated_calls:
            raise BudgetExceededError("max_repeated_calls", next_repeats, self.max_repeated_calls)

        next_cost = self.cost_used_usd + float(cost_usd or 0.0)
        if self.max_cost_usd is not None and next_cost > self.max_cost_usd:
            raise BudgetExceededError("max_cost_usd", round(next_cost, 6), self.max_cost_usd)

        self.steps_used = next_steps
        self._call_counts[sig] = next_repeats
        self.cost_used_usd = next_cost

    def snapshot(self) -> dict[str, Any]:
        return {
            "steps_used": self.steps_used,
            "max_steps": self.max_steps,
            "cost_used_usd": round(self.cost_used_usd, 6),
            "max_cost_usd": self.max_cost_usd,
            "max_repeated_calls": self.max_repeated_calls,
        }
