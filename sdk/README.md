# AgentTrace Python SDK

Zero-dependency Python SDK for instrumenting AI agents and sending structured traces and nested spans to AgentTrace AI.

```python
from agenttrace import AgentTrace

client = AgentTrace(
    api_key="YOUR_API_KEY",
    endpoint="http://localhost:8000",
)

with client.trace("customer-support-agent", input={"ticket": "refund"}) as trace:
    with trace.span("retrieve-customer", span_type="tool", tool_name="customer_db") as span:
        span.set_output({"tier": "enterprise"})
    with trace.span("generate-response", span_type="llm", model="gemini-2.5-flash") as span:
        span.set_output({"reply": "Your refund is approved."})
    trace.set_output({"reply": "Your refund is approved."})
```
