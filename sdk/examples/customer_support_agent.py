"""Example 1: Realistic multi-span customer support agent."""

from __future__ import annotations

import os
import time

from agenttrace import AgentTrace


def run() -> None:
    api_key = os.environ.get("AGENTTRACE_API_KEY", "YOUR_API_KEY")
    endpoint = os.environ.get("AGENTTRACE_ENDPOINT", "http://127.0.0.1:8000")

    client = AgentTrace(
        api_key=api_key,
        endpoint=endpoint,
        timeout=5.0,
        redaction_keys=["internal_billing_pin"],
        fail_silently=False,
    )

    with client.trace(
        "customer-support-agent",
        input={
            "ticket_id": "TCK-4821",
            "customer_message": "I was double-charged for invoice #9910. Can you refund it?",
            "api_key": "sk-demo-should-be-redacted-1234567890",
            "internal_billing_pin": "9842",
        },
        model="gemini-2.5-flash",
        metadata={"channel": "web_chat", "agent_version": "1.2.0"},
        tags=["support", "billing", "production-sim"],
    ) as trace:
        with trace.span(
            "classify-intent",
            span_type="llm",
            model="gemini-2.5-flash",
            input={"message": "I was double-charged for invoice #9910."},
        ) as s1:
            time.sleep(0.09)
            intent = {"intent": "duplicate_charge_refund", "confidence": 0.96}
            s1.set_output(intent).set_tokens(tokens_in=142, tokens_out=28)

        with trace.span(
            "lookup-billing-context",
            span_type="agent",
            input={"ticket_id": "TCK-4821"},
        ) as s2:
            with trace.span(
                "retrieve-customer",
                span_type="tool",
                tool_name="customer_db_lookup",
                input={"ticket_id": "TCK-4821"},
            ) as s2a:
                time.sleep(0.06)
                customer = {"customer_id": "cust_704", "tier": "pro", "currency": "USD"}
                s2a.set_output(customer)

            with trace.span(
                "fetch-invoice-ledger",
                span_type="tool",
                tool_name="billing_ledger_api",
                input={"customer_id": "cust_704", "invoice": "9910"},
            ) as s2b:
                time.sleep(0.08)
                ledger = {
                    "invoice": "9910",
                    "charges": [
                        {"id": "ch_1", "amount": 49.0, "status": "succeeded"},
                        {"id": "ch_2", "amount": 49.0, "status": "succeeded"},
                    ],
                }
                s2b.set_output(ledger)

            s2.set_output({"customer": customer, "duplicate_detected": True})

        with trace.span(
            "check-refund-policy",
            span_type="retrieval",
            input={"intent": "duplicate_charge_refund", "tier": "pro"},
        ) as s3:
            time.sleep(0.05)
            policy = {"auto_approve": True, "max_instant_refund_usd": 250.0}
            s3.set_output(policy)

        with trace.span(
            "generate-response",
            span_type="llm",
            model="gemini-2.5-flash",
            input={"customer": customer, "policy": policy},
        ) as s4:
            time.sleep(0.11)
            reply = (
                "We confirmed a duplicate $49.00 charge on invoice #9910. "
                "Your refund for charge ch_2 has been approved and will arrive in 3-5 business days."
            )
            s4.set_output({"reply": reply}).set_tokens(tokens_in=318, tokens_out=46)

        trace.set_output(
            {
                "resolution": "refund_approved",
                "refunded_charge_id": "ch_2",
                "amount_usd": 49.0,
                "reply": reply,
            }
        )

    print(f"Sent customer-support-agent trace: {trace.trace_id}")


if __name__ == "__main__":
    run()
