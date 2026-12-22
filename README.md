# FailTape (formerly AgentTrace AI)

**Turn a failed AI agent run into an offline regression test so the bug cannot ship again.**

FailTape upgrades the AgentTrace AI modular monolith (FastAPI, SQLAlchemy 2, Alembic, React/TypeScript/Vite, SQLite/PostgreSQL, zero-dependency Python & TypeScript SDKs) with deterministic record-and-replay testing, First Wrong Turn divergence analysis, Fork Point overrides, Merge Guard CI gates, Cost Lens, Failure Families, Review Queue, Loop Breaker budgets, Tool Contracts, Secret Shield, and an MCP Agent Bridge.

> **Backwards Compatibility:** Existing `import agenttrace`, `at_live_` API keys, REST routes (`/api/v1/...`), and SQLite/PostgreSQL databases continue to work unchanged alongside `import failtape` and `ft_live_` keys.

---

## Quick Start (One Command)

Requires Node.js >= 18 and Python >= 3.10.

```powershell
# 1. Install local dependencies (first run)
npm run setup

# 2. Start backend (http://127.0.0.1:8000) and frontend (http://127.0.0.1:5173)
npm run dev
```

Docker Compose (PostgreSQL 16 + backend + frontend):

```bash
docker compose up --build
```

API docs: `http://127.0.0.1:8000/docs`

---

## Core Workflow: Failure → First Wrong Turn → Fork → Test

1. **Tape Recorder (`sdk/failtape/tape.py`):** Records every model/tool request and response to redacted `.tape.json` (or `.tape.zst` with `failtape[compress]`).
2. **Offline Rerun (`sdk/failtape/rerun.py`):** Runs **current** Python agent code against the recorded tape with outbound sockets & HTTP blocked (`SideEffectBlockedError`). Unexpected calls or argument mismatches fail loudly with a structural diff (`TapeMismatchError`).
3. **First Wrong Turn (`/tapes` + `POST /api/v1/tapes/first-wrong-turn`):** Pinpoints the exact step divergence between a passing baseline and a failing run.
4. **Fork Point (`POST /api/v1/tapes/{id}/fork`):** Edit any step's response offline and continue running current code from that step forward. Live calls after a fork require explicit consent (`allow_live_after_fork=True`).
5. **Failure to Test (`POST /api/v1/tapes/{id}/generate-test`):** One-click standalone `pytest` file + `.tape.json` fixture, plus the `failtape.pytest_plugin` (`--failtape-record`, `--failtape-verify`, `failtape_player` fixture).
6. **Merge Guard (`scripts/merge_guard.py` + `.github/workflows/failtape-guard.yml`):** GitHub Action blocking merges on regression with a PR comment summarizing pass/fail, cost delta, and latency delta.

---

## Two-Minute Demo Loop

```powershell
# Passing baseline (exit 0, network blocked, $0 live LLM cost)
.\backend\.venv\Scripts\python.exe scripts\merge_guard.py --tests demo/test_failtape_demo.py --tapes demo/tapes

# Reintroduce the policy bug (exit 1, MERGE BLOCKED with exact step diff)
$env:FAILTAPE_DEMO_BUGGY = "1"
.\backend\.venv\Scripts\python.exe scripts\merge_guard.py --tests demo/test_failtape_demo.py --tapes demo/tapes
Remove-Item Env:FAILTAPE_DEMO_BUGGY
```

See [docs/demo-script.md](docs/demo-script.md) for the full walkthrough.

---

## Python & TypeScript SDKs

```bash
# Core Python SDK (zero runtime dependencies)
pip install ./sdk

# Optional extras
pip install "./sdk[langgraph,otel,mcp,pytest,diff,compress,schema]"
```

```python
from failtape import TapeRecorder, rerun_with_tape

rec = TapeRecorder("refund-agent", input={"amount": 450})
# wrap model/tool calls via rec.call("tool", "name", req, fn)
tape = rec.finish(output={"policy": "human_review"})
tape.save("refund.tape.json")

result = rerun_with_tape(lambda player: my_agent(tape.input_data, player), tape, block_network=True)
assert result.passed
```

TypeScript/Node SDK (zero runtime dependencies): `sdk-ts/` (`@failtape/sdk`).

---

## Architecture & Decisions

- **Modular Monolith:** FastAPI + SQLAlchemy 2 + Alembic (`0001` → `0002` → `0003_failtape_core`) + persistent `background_jobs` table (SQLite local fallback; PostgreSQL `FOR UPDATE SKIP LOCKED` + `LISTEN/NOTIFY` for multiple workers).
- **Security Hardening:** Single-use 60s SSE stream tickets (`POST /api/v1/live/ticket`), raw JWT query params rejected, SHA-256 hashed API keys (`ft_live_` + legacy `at_live_`), SSRF protection on webhooks, Secret Shield leak & prompt-injection scanner, redaction before storage/export, retention cleanup setting.
- **ADRs:**
  - [ADR 001 — Deterministic Failure Analysis First](docs/adr/001-deterministic-analysis.md)
  - [ADR 002 — Honest Record-and-Replay Design](docs/adr/002-replay-design.md)
  - [ADR 003 — Intentional Architecture Exclusions](docs/adr/003-exclusions.md)

---

## Testing, Lint, Build & Benchmarks

```powershell
npm test                                               # Backend + Python SDK + Demo + TS SDK + Frontend Vitest
npm run lint                                           # Ruff + TypeScript tsc + ESLint
npm run build                                          # Vite production bundle
.\backend\.venv\Scripts\python.exe scripts\failtape_benchmark.py
```

Separate small live evaluation set: [evals/live_eval_set.json](evals/live_eval_set.json).

## License

[MIT](LICENSE)
