# AgentTrace AI — Architecture

AgentTrace AI is structured as a clean monorepo with strict separation between ingestion, storage, deterministic analysis, real-time event streaming, the Python SDK, and the React developer interface.

## System Diagram

```mermaid
flowchart LR
    SDK["Python SDK (agenttrace)\nZero-dep stdlib"] -->|POST /api/v1/traces/ingest\nX-API-Key| API["FastAPI Backend\nAuth · Validation · Redaction"]
    OTLP["OpenTelemetry OTLP/JSON"] -->|POST /api/v1/traces/ingest/otlp| API
    API --> DB[("SQLite (dev)\nor PostgreSQL 16 (prod)")]
    API --> Broker["In-process EventBroker\n(per workspace_id)"]
    Broker -->|SSE /api/v1/live/stream| UI["React + TypeScript + Vite\nDeveloper Console"]
    UI -->|REST JSON + JWT| API
    API --> Det["Deterministic Failure\nIntelligence Engine"]
    API -.->|Optional GEMINI_API_KEY| Gemini["Google Gemini REST API"]
    API --> Replay["Replay Studio\n(Reconstruction / Simulation / Webhook)"]
    API --> Eval["Regression & Evaluation\nEngines"]
```

## Components

1. **Backend (`backend/app/`)**
   - `core/config.py`: Environment-driven `Settings` via `pydantic-settings`.
   - `core/security.py`: `hashlib.scrypt` password hashing with random 16-byte salts, HS256 JWT tokens (`PyJWT`), and SHA-256 hashed project API keys (`at_live_...`).
   - `core/redaction.py`: Recursive dictionary/list/string secret scrubber (built-in sensitive keys, regex secret patterns, plus project-defined custom keys).
   - `core/events.py`: Workspace-partitioned async `EventBroker` powering Server-Sent Events (SSE).
   - `models/entities.py`: SQLAlchemy 2.0 relational schema (`User`, `Workspace`, `WorkspaceMember`, `Project`, `APIKey`, `Trace`, `Span`, `ReplayRecord`, `RegressionTest`, `RegressionRun`, `Evaluation`, `EvaluationRun`) with Alembic migrations.
   - `analysis/deterministic.py`: Rule-based failure analyzer producing evidence-backed hypotheses for exceptions, tool failures, timeouts, missing outputs, repeated retries, latency outliers, and cascading parent-child failures.
   - `analysis/ai_provider.py`: Provider abstraction with an optional `GeminiProvider` that falls back cleanly when unconfigured, rate-limited, or timing out.
   - `services/`: Isolated business logic for trace ingestion & OTLP/JSON conversion, trace diffing, 3-mode replay execution, regression testing, and deterministic evaluations.

2. **Python SDK (`sdk/agenttrace/`)**
   - Zero required third-party dependencies.
   - Uses `contextvars.ContextVar` so nested `with trace.span(...):` blocks automatically wire parent-child relationships.
   - Measures wall-clock latency with `time.perf_counter()`, captures exception type/message/traceback, scrubs secrets client-side, and sends payloads with configurable timeouts and graceful error handling.

3. **Frontend (`frontend/src/`)**
   - React 18, TypeScript (strict), Vite, Tailwind CSS (custom obsidian dark & crisp light themes), Recharts, and Lucide icons.
   - Every view queries live backend endpoints; zero fake operational metrics or placeholder traces exist.
