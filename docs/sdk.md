# AgentTrace Python SDK

The `agenttrace` Python package lives in `sdk/` and has **zero required third-party dependencies** (Python 3.10+ stdlib only).

## Installation (Local Editable)

```powershell
backend\.venv\Scripts\pip.exe install -e sdk
```

## Quickstart

```python
from agenttrace import AgentTrace

client = AgentTrace(
    api_key="at_live_...",
    endpoint="http://127.0.0.1:8000",
    timeout=5.0,
    redaction_keys=["internal_billing_pin"],
    fail_silently=True,  # Prevents observability outages from crashing your agent
)

with client.trace(
    "customer-support-agent",
    input={"ticket_id": "TCK-4821"},
    model="gemini-2.5-flash",
    tags=["support"],
) as trace:
    with trace.span("lookup-customer", span_type="tool", tool_name="customer_db") as s1:
        customer = {"tier": "pro"}
        s1.set_output(customer)

        # Nested child spans automatically link to s1 via contextvars
        with trace.span("cache-read", span_type="retrieval") as s1a:
            s1a.set_output({"hit": False})

    with trace.span("generate-reply", span_type="llm", model="gemini-2.5-flash") as s2:
        s2.set_output({"reply": "Approved"}).set_tokens(tokens_in=120, tokens_out=18)

    trace.set_output({"resolution": "approved"})
```

## Features

- **Context-managed traces and nested spans** (`contextvars.ContextVar` tracking).
- **Accurate wall-clock latency** (`time.perf_counter()` in milliseconds).
- **Exception capture** — marks failing span & trace (`error` or `timeout`), records exception type/message/traceback, and re-raises without swallowing your app's error.
- **Client-side redaction** — recursively scrubs sensitive keys and token patterns (`Bearer`, `sk-...`, `AIza...`, `at_live_...`, `ghp_...`) before data leaves your process.
- **Graceful failure handling** — `fail_silently=True` by default with optional `on_error` callback.

## Included Runnable Examples

- `sdk/examples/customer_support_agent.py` — Multi-span support workflow with nested spans and secret redaction.
- `sdk/examples/failing_research_agent.py` — Slow retrieval outlier, 3x tool retry loop, `TimeoutError`, and cascading failure.
- `sdk/examples/compare_v1_v2_agents.py` — Runs v1 (faulty, slower) and v2 (fixed, faster) traces for Trace Diff, Regression Lab, and Evaluation Lab.
