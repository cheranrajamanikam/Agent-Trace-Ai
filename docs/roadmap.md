# Roadmap

Planned improvements that are **not yet implemented** in v0.1.0:

- Redis-backed event broker for horizontally scaled multi-worker SSE / WebSocket live streaming.
- Short-lived stream tickets or HttpOnly cookie auth for SSE to avoid query-string tokens.
- Per-IP and per-API-key rate limiting on auth and trace ingestion endpoints.
- Native framework adapters for LangChain, LangGraph, and LlamaIndex (built on verified framework APIs).
- Full OTLP/gRPC receiver alongside the existing OTLP/JSON HTTP adapter.
- Role-based access control (viewer/editor/admin invites) inside shared workspaces.
- Trace retention policies, export (JSON/CSV), and automated scheduled regression suites.
- External Postgres CI workflow and Playwright end-to-end tests.
