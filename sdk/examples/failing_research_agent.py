"""Example 2: Intentionally failing research agent for debugging demos.

Demonstrates:
- Slow retrieval outlier
- Repeated tool retries (loop detection)
- Simulated TimeoutError inside a tool call
- Cascading parent-child failure propagation
"""

from __future__ import annotations

import os
import time

from agenttrace import AgentTrace


def run() -> None:
    api_key = os.environ.get("AGENTTRACE_API_KEY", "YOUR_API_KEY")
    endpoint = os.environ.get("AGENTTRACE_ENDPOINT", "http://127.0.0.1:8000")

    client = AgentTrace(api_key=api_key, endpoint=endpoint, timeout=5.0, fail_silently=False)

    with client.trace(
        "market-research-agent",
        input={"topic": "Q4 semiconductor supply chain risk", "max_sources": 5},
        model="gemini-2.5-pro",
        metadata={"agent_version": "0.9.4", "environment": "staging"},
        tags=["research", "expected-failure"],
    ) as trace:
        with trace.span(
            "plan-research-queries",
            span_type="llm",
            model="gemini-2.5-pro",
            input={"topic": "Q4 semiconductor supply chain risk"},
        ) as s1:
            time.sleep(0.08)
            s1.set_output({"queries": ["fab utilization Q4", "wafer lead times 2026"]}).set_tokens(
                tokens_in=190, tokens_out=42
            )

        with trace.span(
            "gather-external-sources",
            span_type="agent",
            input={"queries": ["fab utilization Q4", "wafer lead times 2026"]},
        ):
            with trace.span(
                "vector-kb-search",
                span_type="retrieval",
                input={"query": "fab utilization Q4", "top_k": 25},
                metadata={"timeout_ms": 1000},
            ) as slow_span:
                time.sleep(1.15)
                slow_span.set_output({"hits": 12, "note": "Unindexed cold cache scan"})

            # Repeated retry loop on failing external web search tool
            for attempt in range(1, 4):
                try:
                    with trace.span(
                        "web-search-api",
                        span_type="tool",
                        tool_name="external_web_search",
                        input={"query": "wafer lead times 2026", "attempt": attempt},
                        metadata={"attempt": attempt, "timeout_ms": 150},
                    ):
                        time.sleep(0.07)
                        if attempt < 3:
                            raise RuntimeError(
                                f"HTTP 503 Service Unavailable from upstream search API (attempt {attempt})"
                            )
                        raise TimeoutError(
                            "external_web_search timed out after exceeding 150ms deadline"
                        )
                except (RuntimeError, TimeoutError):
                    if attempt == 3:
                        raise


if __name__ == "__main__":
    try:
        run()
    except TimeoutError as exc:
        print(f"Captured expected failure and sent trace to AgentTrace: {exc}")
