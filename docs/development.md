# Local Development Guide (Windows 11)

## Required Software

- **Node.js 18+** (includes `npm`)
- **Python 3.10+** (select "Add Python to PATH" during installation)
- **Git**
- *Optional:* **Docker Desktop** (only needed for PostgreSQL / containerized deployment)

## 1. First-Time Setup

From the project root:

```powershell
npm run setup
```

This creates `backend\.venv`, installs backend + editable `sdk/` dependencies, installs `frontend` npm packages, safely copies `.env.example` → `.env` if missing (without overwriting existing credentials), and runs `alembic upgrade head`.

## 2. Environment Check

```powershell
npm run check
```

Verifies Node.js, npm, Python, virtual environment packages, frontend dependencies, `.env`, database reachability, and availability of ports `8000` and `5173`.

## 3. Single-Command Startup

```powershell
npm run dev
```

`scripts/dev.mjs` automatically:
1. Ensures `.env` exists (bootstraps from `.env.example` if missing).
2. Verifies local dependencies (runs `scripts/setup.ps1` if missing; never modifies global system packages).
3. Detects port conflicts on `8000` and `5173` with owning PID hints.
4. Checks database connectivity (auto-starts Docker Compose `db` when configured for PostgreSQL) and runs `alembic upgrade head`.
5. Starts FastAPI (`uvicorn --reload`) and waits until `http://127.0.0.1:8000/api/v1/health` confirms DB connectivity.
6. Starts Vite (`--strictPort`) pointing at the backend URL and prints the local URLs banner.
7. Streams labeled `[backend]` and `[frontend]` logs in one terminal and cleans up full Windows process trees on `Ctrl+C`.

### Local URLs

- **Frontend UI:** http://127.0.0.1:5173
- **Backend API:** http://127.0.0.1:8000
- **OpenAPI Docs:** http://127.0.0.1:8000/docs
- **Health Check:** http://127.0.0.1:8000/api/v1/health

## 4. Stopping Services

Press **`Ctrl+C`** in the `npm run dev` terminal, or run:

```powershell
npm run stop
```

## 5. Run Example Python Agents

1. Open http://127.0.0.1:5173, create an account, and go to **Settings & Keys**.
2. Click **Generate API Key** and copy the `at_live_...` key.
3. Run:

```powershell
.\scripts\run-examples.ps1 -ApiKey "at_live_YOUR_KEY"
```

## 6. Run Tests, Lint & Build

```powershell
npm test
npm run lint
npm run build
```

## 7. Docker Compose (PostgreSQL Production-Style)

```powershell
docker compose up --build
```
