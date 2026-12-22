"""Demo agent demonstrating the complete FailTape loop:

    agent fails -> recorded to tape -> converted to offline pytest test
    -> fix passes -> reintroduced bug fails and blocks Merge Guard CI.
"""
from __future__ import annotations

from typing import Any


def run_refund_agent(ticket: dict[str, Any], player: Any, *, buggy: bool = False) -> dict[str, Any]:
    """Refund agent that must verify high-value tickets (> $200) for human review."""
    customer = player.call("tool", "lookup_customer", {"customer_id": ticket["customer_id"]})
    amount = float(ticket["amount"])

    if buggy:
        # Bug: ignores threshold check and sends auto-approve prompt to model!
        decision = player.call(
            "model",
            "gemini-3.1-flash-lite",
            {"policy": "auto_approve", "amount": amount, "tier": customer["tier"]},
        )
    else:
        policy = "human_review" if amount > 200 and customer["tier"] != "enterprise" else "auto_approve"
        decision = player.call(
            "model",
            "gemini-3.1-flash-lite",
            {"policy": policy, "amount": amount, "tier": customer["tier"]},
        )

    return {
        "ticket_id": ticket["ticket_id"],
        "policy": decision["policy"],
        "approved": decision["approved"],
    }
