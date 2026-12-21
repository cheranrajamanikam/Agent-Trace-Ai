# AgentTrace AI

**Understand, debug, replay, and improve your AI agents.**

AgentTrace AI is a local-first AI agent observability, debugging, replay, and reliability platform built from the ground up with **FastAPI**, **SQLAlchemy 2.0**, **Alembic**, **React + TypeScript + Vite**, and a zero-dependency **Python SDK**.

---

## Why AgentTrace AI

When an AI agent fails, misbehaves, or slows down, developers need concrete answers grounded in recorded execution evidence:

1. What did my AI agent do?
2. Which model or tool was involved?
3. Where did the execution fail?
4. Why might it have failed?
5. How long did each operation take?
6. What did the agent receive and return?
7. Can I reconstruct or simulate the execution?
8. Did my latest changes make the agent better or worse?
9. How can I prevent this failure from happening again?

Every metric, timeline, diff, finding, replay, regression test, and evaluation in AgentTrace AI is backed strictly by real database records — never fabricated operational data.

---

## Architecture

```mermaid
flowchart LR
    SDK["Python SDK (agenttrace)\nZero-dep stdlib"] -->|POST /api/v1/traces/ingest\nX-API-Key| API["FastAPI Backend\nAuth · Validation · Redaction"]
    OTLP["OpenTelemetry OTLP/JSON"] -->|POST /api/v1/traces/ingest/otlp| API
    API --> DB[("SQLite (local dev)\nor PostgreSQL 16 (Docker)")]
    API --> Broker["EventBroker\n(per workspace_id)"]
    Broker -->|SSE /api/v1/live/stream| UI["React + TypeScript + Vite\nDeveloper Console"]
    UI -->|REST JSON + JWT| API
    API --> Det["Deterministic Failure\nIntelligence Engine"]
    API -.->|Optional GEMINI_API_KEY| Gemini["Google Gemini REST API"]
```

See [docs/architecture.md](docs/architecture.md) for details.

---

## Core Modules

| Module | What It Does |
| --- | --- |
| **Dashboard** | Real DB-derived KPIs (total traces, success rate, errors/timeouts, avg & P95 latency), 14-day execution trend chart, error distribution, recent activity, and projects summary. Honest empty state with SDK quickstart when no traces exist. |
| **Trace Explorer** | Search, filter by project/status/model/tool, sort by timestamp or duration, paginate, inspect, and delete recorded traces. |
| **Execution Timeline** | Hierarchical parent-child span tree with proportional Gantt waterfall bars, failure highlighting, and synchronized span detail panel (input, output, error, traceback, tokens, metadata). |
| **Failure Intelligence** | Deterministic rule-based engine detecting exceptions, failed tool calls, timeouts, missing outputs, repeated retries/loops, latency outliers, and cascading parent-child failures. Pairs recorded evidence with hedged possible explanations and debugging actions. Optional Gemini-assisted summary falls back cleanly when unconfigured. |
| **Replay Studio** | Three explicitly separated modes: (1) Recorded Reconstruction, (2) Deterministic Simulated Execution with input/span mock overrides, and (3) Authorized Live Re-execution via a configured project webhook with explicit confirmation and SSRF protections. |
| **Trace Diff** | Compares two stored traces side-by-side: status/duration/error deltas, execution path summary, span-by-span alignment, tool additions/removals, and JSON input/output diffs. |
| **Regression Lab** | Turns recorded failures into repeatable deterministic regression tests (`trace_status`, `max_duration_ms`, `forbid_error_types`, `require_all_tools_succeed`, `required_output_keys`, `output_contains`, `min_spans`) with run history and per-assertion evidence. |
| **Evaluation Lab** | Configurable deterministic evaluation suites (`output_presence`, `expected_output_contains`, `tool_execution_success`, `max_duration_ms`, `no_errors`, `required_output_fields`, optional `gemini_rubric`) with weighted scoring, historical runs, and run-to-run comparison. |
| **Live Monitor** | Real-time Server-Sent Events (SSE) stream with connection state indicator, incoming trace feed, pause snapshot/resume, and clear controls. |
| **Settings & API Keys** | Workspace-isolated project management, SHA-256 hashed API keys (shown once at creation), custom redaction keys, and optional Replay webhook configuration. |
| **OTLP/JSON Ingestion** | `POST /api/v1/traces/ingest/otlp` converts standard OpenTelemetry OTLP/JSON `resourceSpans` into AgentTrace traces and spans. |

---

## Technology Stack

- **Frontend:** React 18, TypeScript (strict), Vite 5, Tailwind CSS 3.4, Recharts, Lucide React, React Router 6, Vitest + React Testing Library
- **Backend:** Python 3.11+, FastAPI, Pydantic v2, SQLAlchemy 2.0, Alembic, PyJWT, HTTPX, stdlib `scrypt` password hashing, SSE
- **Database:** SQLite (default zero-setup local dev) or PostgreSQL 16 (via Docker Compose)
- **Python SDK:** Zero-dependency `agenttrace` package (`contextvars` nested spans, latency measurement, exception capture, client-side redaction, graceful error handling)
- **Optional AI Provider:** Google Gemini REST API (`GEMINI_API_KEY`) — completely optional

---

## Quickstart (Windows 11 — Single Command)

### Required Software

- **Node.js 18+** (includes `npm`)
- **Python 3.10+** (checked "Add Python to PATH" during install)
- **Git**
- *Optional:* **Docker Desktop** (only if using PostgreSQL instead of the default local SQLite database)

### 1. First-Time Setup

```powershell
cd "c:\Users\chera\Desktop\AGENTTRACE AI"
npm run setup
```

`npm run setup` safely copies `.env.example` → `.env` (never overwriting existing credentials), creates `backend\.venv`, installs backend + editable SDK + frontend dependencies, and applies Alembic migrations.

### 2. Environment Configuration

Local development works out of the box with zero external services (`DATABASE_URL=sqlite:///./agenttrace.db`).
If `.env` does not exist yet, `npm run dev` automatically creates it from `.env.example`.
Edit `.env` only if you want to switch to PostgreSQL or add an optional `GEMINI_API_KEY`.

### 3. Start Everything with One Command

```powershell
npm run dev
```

This single command checks prerequisites and ports, ensures the database is ready (starting Docker Compose `db` automatically if `DATABASE_URL` points to PostgreSQL), applies `alembic upgrade head`, launches the FastAPI backend, waits until `/api/v1/health` reports database connectivity, launches the Vite frontend, and streams labeled `[backend]` and `[frontend]` logs in one terminal.

### Local URLs

| Service | URL |
| --- | --- |
| **Frontend UI** | http://127.0.0.1:5173 |
| **Backend API** | http://127.0.0.1:8000 |
| **OpenAPI Docs (Swagger)** | http://127.0.0.1:8000/docs |
| **Health Check** | http://127.0.0.1:8000/api/v1/health |

### 4. Stop the Application

Press **`Ctrl+C`** in the terminal running `npm run dev` — it cleanly terminates both backend and frontend process trees.
If a stray process is still holding port `8000` or `5173`, run:

```powershell
npm run stop
```

### 5. Send Example Traces

1. Register an account at http://127.0.0.1:5173.
2. Go to **Settings & Keys** → **Generate API Key** and copy the `at_live_...` key.
3. Run the 3 example agents (including an intentional failure and a v1/v2 comparison pair):

```powershell
.\scripts\run-examples.ps1 -ApiKey "at_live_YOUR_KEY"
```

### Useful Root Scripts

| Command | Action |
| --- | --- |
| `npm run dev` | Start backend + frontend + migrations in one terminal |
| `npm run setup` | Install local Python/SDK/frontend deps and initialize `.env` + DB |
| `npm run check` | Verify Node, Python, deps, `.env`, DB reachability, and ports |
| `npm run stop` | Stop any running services on ports `8000` / `5173` |
| `npm test` | Run backend pytest, SDK pytest, and frontend Vitest |
| `npm run lint` | Run Ruff, TypeScript check (`tsc --noEmit`), and ESLint |
| `npm run build` | Build the production frontend bundle |

### Optional: Full Docker Compose Stack (PostgreSQL 16)

```powershell
docker compose up --build
```

---

## Python SDK Example

```python
from agenttrace import AgentTrace

client = AgentTrace(
    api_key="at_live_YOUR_KEY",
    endpoint="http://127.0.0.1:8000",
    timeout=5.0,
    redaction_keys=["internal_billing_pin"],
)

with client.trace("customer-support-agent", input={"ticket_id": "TCK-4821"}) as trace:
    with trace.span("retrieve-customer", span_type="tool", tool_name="customer_db") as s1:
        s1.set_output({"tier": "pro"})

    with trace.span("generate-response", span_type="llm", model="gemini-2.5-flash") as s2:
        s2.set_output({"reply": "Your refund is approved."}).set_tokens(tokens_in=142, tokens_out=28)

    trace.set_output({"resolution": "refund_approved"})
```

Full SDK documentation: [docs/sdk.md](docs/sdk.md).

---

## Project Structure

```text
agenttrace-ai/
├── backend/
│   ├── alembic/                  # Database migrations (SQLite & PostgreSQL)
│   ├── app/
│   │   ├── analysis/             # Deterministic engine & optional Gemini provider
│   │   ├── api/routes/           # FastAPI REST & SSE routes
│   │   ├── core/                 # Config, scrypt/JWT/API-key security, redaction, EventBroker
│   │   ├── database/             # SQLAlchemy 2.0 session & base
│   │   ├── models/               # ORM entities
│   │   ├── schemas/              # Pydantic v2 schemas
│   │   ├── services/             # Ingestion, OTLP, diff, replay, regression, evaluation
│   │   └── main.py
│   ├── tests/                    # Pytest API & workflow suite
│   ├── Dockerfile
│   ├── pyproject.toml
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/           # AppShell, ExecutionTimeline, Badges, JsonBlock, States
│   │   ├── contexts/             # Auth, workspace, project, theme & live SSE state
│   │   ├── pages/                # 10 functional application pages
│   │   ├── services/             # Typed API client
│   │   ├── types/                # TypeScript domain interfaces
│   │   ├── utils/                # Formatting helpers
│   │   └── __tests__/            # Vitest + React Testing Library tests
│   ├── Dockerfile
│   └── package.json
├── sdk/
│   ├── agenttrace/               # Zero-dependency Python SDK
│   ├── examples/                 # 3 runnable example agents
│   ├── tests/                    # SDK unit tests
│   └── pyproject.toml
├── docs/                         # Architecture, API, SDK, Security, Dev, Roadmap, Contributing
├── scripts/                      # Windows PowerShell helper scripts
├── docker-compose.yml
├── .env.example
└── .gitignore
```

---

## Running Tests & Verification

```powershell
# Backend tests
cd backend; .\.venv\Scripts\python.exe -m pytest -v

# SDK tests
cd sdk; ..\backend\.venv\Scripts\python.exe -m pytest -v

# Python lint
.\backend\.venv\Scripts\ruff.exe check backend\app backend\tests sdk\agenttrace sdk\tests

# Frontend checks
cd frontend; npx tsc --noEmit; npm run lint; npm test; npm run build
```

---

## Documentation

- [Architecture](docs/architecture.md)
- [REST & SSE API Reference](docs/api.md)
- [Python SDK Guide](docs/sdk.md)
- [Security & Privacy](docs/security.md)
- [Local Development (Windows 11)](docs/development.md)
- [Roadmap](docs/roadmap.md)
- [Contributing](docs/CONTRIBUTING.md)

---

## Current Limitations

- Live SSE `EventBroker` is in-process (`asyncio.Queue`); multi-worker deployments require Redis Pub/Sub.
- Live SSE authentication uses a query-string JWT (`?token=...`) due to browser `EventSource` limitations.
- Rate-limiting middleware is not yet included for auth or ingestion routes.
- LangChain / LangGraph / LlamaIndex native adapters are planned but not yet implemented (standard OTLP/JSON ingestion is implemented).
- No external security audit or compliance certifications have been obtained.
- Automated UI screenshots were not captured during initial build because Chrome remote debugging (`DevToolsActivePort`) was unavailable in the build environment.

See [docs/roadmap.md](docs/roadmap.md) for planned improvements.
