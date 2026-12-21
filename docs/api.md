# AgentTrace AI — REST & SSE API Reference

Base URL (local development): `http://127.0.0.1:8000`

Interactive OpenAPI docs are automatically served at `http://127.0.0.1:8000/docs`.

## Authentication

- **User / UI routes**: `Authorization: Bearer <jwt>` and optional `X-Workspace-Id: <workspace_id>`.
- **Ingestion routes**: `X-API-Key: at_live_...` (recommended for SDK/OTLP) or `Authorization: Bearer <jwt>`.
- **Live SSE stream**: `GET /api/v1/live/stream?token=<jwt>&workspace_id=<id>`.

## Endpoints Summary

### Health
- `GET /health` — Service health, database connectivity, and whether `GEMINI_API_KEY` is configured.
- `GET /api/v1/health` — Same payload under `/api/v1`.

### Auth & Workspaces
- `POST /api/v1/auth/register` — Creates user, personal workspace, owner membership, and an empty starter project.
- `POST /api/v1/auth/login` — Authenticates and returns JWT + workspace list.
- `GET /api/v1/auth/me` — Returns current user and active workspace.
- `GET /api/v1/workspaces` — Lists workspaces the authenticated user belongs to.
- `POST /api/v1/workspaces` — Creates a new workspace with an empty starter project.

### Projects & API Keys
- `GET /api/v1/projects` — Lists projects in the active workspace with real trace/error counts.
- `POST /api/v1/projects` — Creates a project.
- `PATCH /api/v1/projects/{project_id}` — Updates project metadata, custom `redaction_keys`, or `replay_webhook_url`.
- `DELETE /api/v1/projects/{project_id}` — Deletes a project and cascades its traces/keys.
- `GET /api/v1/projects/{project_id}/api-keys` — Lists key metadata (prefixes only, never raw keys).
- `POST /api/v1/projects/{project_id}/api-keys` — Generates a new key; returns `raw_key` exactly once.
- `DELETE /api/v1/projects/{project_id}/api-keys/{key_id}` — Revokes (deletes) an API key.

### Trace Ingestion & Querying
- `POST /api/v1/traces/ingest` — Ingests a trace with nested/flat spans, applies redaction, computes missing durations, and broadcasts a live SSE event.
- `POST /api/v1/traces/ingest/otlp` — Converts standard OpenTelemetry OTLP/JSON `resourceSpans` into AgentTrace traces and spans.
- `GET /api/v1/dashboard/metrics` — Computes real DB metrics (totals, success rate, avg/P95 latency, error distribution, 14-day trend, recent traces, projects summary, available models/tools).
- `GET /api/v1/traces` — Supports `project_id`, `status`, `search`, `model`, `tool`, `date_from`, `date_to`, `sort_by`, `sort_order`, `page`, and `page_size`.
- `GET /api/v1/traces/{trace_id}` — Returns full trace details and ordered spans.
- `DELETE /api/v1/traces/{trace_id}` — Deletes a trace.

### Failure Intelligence, Replay Studio & Trace Diff
- `GET /api/v1/traces/{trace_id}/analyze?use_ai=false` — Deterministic findings + optional Gemini analysis.
- `POST /api/v1/traces/{trace_id}/analyze` — Body: `{"use_ai": true|false}`.
- `POST /api/v1/traces/diff` — Compares `trace_a_id` and `trace_b_id` across path, spans, tools, latency, errors, inputs, and outputs.
- `POST /api/v1/traces/{trace_id}/replay` — Modes: `recorded_reconstruction`, `simulated_execution`, or `live_reexecution` (requires `confirm_live_execution: true` and project `replay_webhook_url`).
- `GET /api/v1/traces/{trace_id}/replays` — Lists replay history for a trace.

### Regression Lab
- `GET /api/v1/regressions` — Lists tests with run counts and latest status.
- `POST /api/v1/regressions` — Creates a custom regression test.
- `POST /api/v1/regressions/from-trace/{trace_id}` — Auto-generates expectations from an existing trace.
- `PATCH /api/v1/regressions/{test_id}` — Updates expectations or active state.
- `DELETE /api/v1/regressions/{test_id}` — Deletes a regression test.
- `POST /api/v1/regressions/{test_id}/run` — Evaluates assertions against `trace_id` or latest matching trace name.
- `GET /api/v1/regressions/{test_id}/runs` — Lists historical runs with per-assertion evidence.

### Evaluation Lab
- `GET /api/v1/evaluations` — Lists evaluation suites.
- `POST /api/v1/evaluations` — Creates an evaluation suite (`output_presence`, `expected_output_contains`, `tool_execution_success`, `max_duration_ms`, `no_errors`, `required_output_fields`, optional `gemini_rubric`).
- `POST /api/v1/evaluations/{eval_id}/run` — Executes evaluation against `trace_ids` or recent `limit` traces.
- `GET /api/v1/evaluations/{eval_id}/runs` — Lists historical evaluation runs.
- `GET /api/v1/evaluations/{eval_id}/compare?run_a_id=...&run_b_id=...` — Compares two runs side-by-side.

### Live Monitoring
- `GET /api/v1/live/stream?token=<jwt>&workspace_id=<id>` — SSE stream emitting `connected`, `heartbeat`, `trace.ingested`, and `trace.failed`.
