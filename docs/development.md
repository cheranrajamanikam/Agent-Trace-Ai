# Local Development Guide (Windows 11)

## Prerequisites

- Python 3.11+
- Node.js 20+ (and `npm`)
- Git
- Optional: Docker Desktop (only needed for PostgreSQL / containerized deployment)

## 1. Environment Configuration

Copy `.env.example` to `.env`:

```powershell
Copy-Item .env.example .env
```

By default, local development uses SQLite (`DATABASE_URL=sqlite:///./agenttrace.db`) and requires zero external services. Add `GEMINI_API_KEY=` only if you want optional AI-assisted failure explanations.

## 2. Backend Setup & Startup

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
.\.venv\Scripts\pip.exe install --no-build-isolation --no-deps -e ..\sdk
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000
```

Or run the helper script from the repo root:

```powershell
.\scripts\dev-backend.ps1
```

## 3. Frontend Setup & Startup

```powershell
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

Or run:

```powershell
.\scripts\dev-frontend.ps1
```

## 4. Run Example Python Agents

1. Open `http://127.0.0.1:5173`, create an account, and go to **Settings & Keys**.
2. Click **Generate API Key** and copy the `at_live_...` key.
3. Run:

```powershell
.\scripts\run-examples.ps1 -ApiKey "at_live_YOUR_KEY"
```

## 5. Run Tests & Checks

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

## 6. Docker Compose (PostgreSQL Production-Style)

```powershell
docker compose up --build
```
