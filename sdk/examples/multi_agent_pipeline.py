"""Example 4: Multi-agent delegation + multilingual traces (EN, HI, ES)."""

from __future__ import annotations

import os
import time

from agenttrace import AgentTrace


def run() -> None:
    api_key = os.environ.get("AGENTTRACE_API_KEY", "YOUR_API_KEY")
    endpoint = os.environ.get("AGENTTRACE_ENDPOINT", "http://127.0.0.1:8000")
    client = AgentTrace(api_key=api_key, endpoint=endpoint, max_retries=2)

    scenarios = [
        ("en", "Can you verify my refund status for invoice #401?", "v2.1.0", False),
        ("hi", "मेरा ऑर्डर #882 अभी तक नहीं आया है, कृपया मदद करें।", "v2.1.0", False),
        ("es", "Hola, necesito un reembolso por el pedido duplicado #991", "v2.1.0", True),
        ("fr", "Bonjour, j'ai un problème avec ma commande #512", "v2.0.0", False),
    ]

    for idx, (lang, msg, ver, should_fail) in enumerate(scenarios, start=1):
        try:
            with client.trace(
                "orchestrator-agent",
                agent_name="orchestrator-agent",
                agent_version=ver,
                session_id=f"sess-multi-{idx}",
                input={"message": msg, "locale": lang},
                model="gemini-3.1-flash-lite",
                tags=["multi-agent", f"lang-{lang}"],
            ) as trace:
                with trace.span("triage-agent", span_type="agent", input={"message": msg}) as triage:
                    time.sleep(0.04)
                    triage.set_output({"route": "billing" if idx % 2 else "shipping"})

                with trace.span("billing-agent", span_type="agent") as sub:
                    with trace.span(
                        "lookup-ledger",
                        span_type="tool",
                        tool_name="ledger_api",
                        input={"session": f"sess-multi-{idx}"},
                    ) as tool:
                        time.sleep(0.05)
                        if should_fail:
                            raise TimeoutError("ledger_api timed out after 50ms")
                        tool.set_output({"ok": True})
                    with trace.span(
                        "compose-reply",
                        span_type="llm",
                        model="gemini-3.1-flash-lite",
                    ) as llm:
                        time.sleep(0.04)
                        llm.set_output({"reply": "Resolved"}).set_tokens(tokens_in=95, tokens_out=22)
                    sub.set_output({"status": "done"})
                trace.set_output({"reply": "Resolved", "lang": lang})
        except TimeoutError:
            pass

    print("Multi-agent multilingual traces sent:", client.stats)


if __name__ == "__main__":
    run()
