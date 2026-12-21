# Integrations & Framework Adapters

## Verified Integrations
- **Python SDK (`sdk/agenttrace/`)**: Zero required third-party dependencies, `async_mode` bounded batch queue, exponential backoff retries, idempotency keys, secret redaction.
- **OpenTelemetry OTLP/JSON**: `POST /api/v1/traces/ingest/otlp` and `AgentTraceOTLPExporter`.
- **LangChain / LangGraph Callback**: `AgentTraceLangChainCallback` in `sdk/agenttrace/adapters/langchain.py` (duck-typed, zero hard dependency).
- **Google Gemini**: Optional AI-assisted failure summary, Debugging Copilot, and multilingual trace translation via `GEMINI_API_KEY` + `GEMINI_MODEL` (default `gemini-3.1-flash-lite`).
- **Alerting & Webhooks**: Configurable alert rules (`latency_ms`, `error_flag`, `cost_usd`, `tokens`) with hourly fingerprint deduplication and integration registry (`webhook`, `slack`, `email`, `exporter`).
