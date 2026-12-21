# Contributing to AgentTrace AI

Thank you for your interest in improving AgentTrace AI.

## Workflow

1. Fork or branch from `main`.
2. Make focused, well-scoped changes.
3. Verify locally:
   - `backend\.venv\Scripts\python.exe -m pytest -v` (in `backend/` and `sdk/`)
   - `backend\.venv\Scripts\ruff.exe check backend\app backend\tests sdk\agenttrace sdk\tests`
   - `npx tsc --noEmit`, `npm run lint`, `npm test`, and `npm run build` (in `frontend/`)
4. Never commit `.env`, `*.db`, API keys, or real user/trace secrets.
5. Open a pull request describing the problem, change, and exact verification commands run.
