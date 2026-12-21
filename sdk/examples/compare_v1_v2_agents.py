"""Example 3: Runs order-fulfillment-agent v1 (slower, faulty) and v2 (faster, fixed)
to demonstrate Trace Diff, Regression Lab, and Evaluation Lab."""

from __future__ import annotations

import os
import time

from agenttrace import AgentTrace


def run_v1(client: AgentTrace) -> str | None:
    with client.trace(
        "order-fulfillment-agent",
        input={"order_id": "ORD-7712", "items": ["SKU-PRO-1"], "region": "us-east"},
        model="gemini-2.0-flash",
        metadata={"agent_version": "1.0.0"},
        tags=["orders", "v1"],
    ) as trace:
        with trace.span(
            "validate-inventory",
            span_type="tool",
            tool_name="inventory_api",
            input={"sku": "SKU-PRO-1"},
        ) as s1:
            time.sleep(0.18)
            s1.set_output({"in_stock": True, "warehouse": "us-east-2"})

        with trace.span(
            "legacy-shipping-quote",
            span_type="tool",
            tool_name="shipping_v1_api",
            input={"order_id": "ORD-7712"},
        ) as s2:
            time.sleep(0.24)
            s2.status = "error"
            s2.error_type = "KeyError"
            s2.error_message = "Missing 'postal_code' in shipping payload"

        with trace.span(
            "draft-confirmation",
            span_type="llm",
            model="gemini-2.0-flash",
            input={"order_id": "ORD-7712"},
        ) as s3:
            time.sleep(0.12)
            s3.set_output({"message": "Order received but shipping quote failed."}).set_tokens(
                tokens_in=110, tokens_out=22
            )

        trace.status = "error"
        trace.error_type = "ShippingQuoteError"
        trace.error_message = "Could not compute shipping estimate using legacy_shipping_quote."
        trace.set_output({"order_id": "ORD-7712", "status": "pending_manual_review"})
    return trace.trace_id


def run_v2(client: AgentTrace) -> str | None:
    with client.trace(
        "order-fulfillment-agent",
        input={"order_id": "ORD-7712", "items": ["SKU-PRO-1"], "region": "us-east", "postal_code": "10001"},
        model="gemini-2.5-flash",
        metadata={"agent_version": "2.0.0"},
        tags=["orders", "v2"],
    ) as trace:
        with trace.span(
            "validate-inventory",
            span_type="tool",
            tool_name="inventory_api",
            input={"sku": "SKU-PRO-1"},
        ) as s1:
            time.sleep(0.06)
            s1.set_output({"in_stock": True, "warehouse": "us-east-2"})

        with trace.span(
            "shipping-quote-v2",
            span_type="tool",
            tool_name="shipping_v2_api",
            input={"order_id": "ORD-7712", "postal_code": "10001"},
        ) as s2:
            time.sleep(0.07)
            s2.set_output({"carrier": "UPS", "eta_days": 2, "cost_usd": 12.50})

        with trace.span(
            "draft-confirmation",
            span_type="llm",
            model="gemini-2.5-flash",
            input={"order_id": "ORD-7712", "carrier": "UPS", "eta_days": 2},
        ) as s3:
            time.sleep(0.08)
            s3.set_output(
                {"message": "Order ORD-7712 confirmed! UPS delivery estimated in 2 business days."}
            ).set_tokens(tokens_in=135, tokens_out=26)

        trace.set_output(
            {
                "order_id": "ORD-7712",
                "status": "confirmed",
                "carrier": "UPS",
                "eta_days": 2,
                "shipping_cost_usd": 12.50,
            }
        )
    return trace.trace_id


def run() -> None:
    api_key = os.environ.get("AGENTTRACE_API_KEY", "YOUR_API_KEY")
    endpoint = os.environ.get("AGENTTRACE_ENDPOINT", "http://127.0.0.1:8000")
    client = AgentTrace(api_key=api_key, endpoint=endpoint, timeout=5.0, fail_silently=False)

    t1 = run_v1(client)
    t2 = run_v2(client)
    print(f"Sent v1 trace: {t1}")
    print(f"Sent v2 trace: {t2}")


if __name__ == "__main__":
    run()
