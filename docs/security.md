# Security & Privacy

This document describes the security controls actually implemented in AgentTrace AI and the remaining limitations of the current release.

## Implemented Safeguards

- **Password hashing**: Stdlib `hashlib.scrypt` (`N=16384, r=8, p=1`) with a unique random 16-byte salt per user and constant-time comparison (`hmac.compare_digest`).
- **API key protection**: Keys (`at_live_...`) are generated with `secrets.token_urlsafe(32)`. Only the SHA-256 hash and a short display prefix are stored in the database; the raw key is returned exactly once at creation.
- **Workspace isolation**: Every authenticated REST endpoint and SSE stream enforces workspace membership and filters database queries by `workspace_id`. Cross-workspace resource IDs return `404`.
- **Sensitive-field redaction**: Both the Python SDK and backend recursively redact sensitive dictionary keys (`password`, `api_key`, `token`, `authorization`, `credit_card`, `ssn`, `private_key`, etc.) and common credential regex patterns (`Bearer ...`, `sk-...`, `AIza...`, `at_live_...`, `ghp_...`), plus custom per-project keys.
- **Replay safety & SSRF guard**:
  - Recorded reconstruction and simulated execution **never** execute recorded tool calls.
  - Live re-execution requires both a configured project `replay_webhook_url` and explicit `confirm_live_execution=true`.
  - By default (`ALLOW_LOCAL_REPLAY_WEBHOOKS=false`), localhost and private/reserved IP targets are rejected, and redirects are disabled.
- **Request validation & hardening**: Strict Pydantic v2 schemas, 5 MB request body limit middleware, safe generic 500 JSON responses (no stack traces leaked), and basic security response headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`).
- **No secret leakage**: Frontend never holds `GEMINI_API_KEY` or signing secrets. `.env`, `*.db`, and key files are ignored via `.gitignore`.

## Known Limitations

- The default `.env.example` JWT secret is a placeholder; replace `JWT_SECRET_KEY` with a strong random value before any shared or production deployment.
- Live SSE streams pass the JWT as a query parameter (`?token=...`) because the browser `EventSource` API does not support custom `Authorization` headers. In production, reverse-proxy logs should redact query parameters or migrate to short-lived single-use stream tickets / cookies.
- The live `EventBroker` is in-process (`asyncio.Queue`); multi-worker deployments should swap it for Redis Pub/Sub.
- No rate-limiting middleware is enabled yet for auth or ingestion endpoints.
- AgentTrace AI has not undergone an external security audit or compliance certification (e.g., SOC 2, ISO 27001).
