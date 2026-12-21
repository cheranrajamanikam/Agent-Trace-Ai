# Start AgentTrace AI backend on Windows 11 (PowerShell)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location "$Root\backend"

if (-not (Test-Path ".venv\Scripts\python.exe")) {
    Write-Host "Creating Python virtual environment..."
    python -m venv .venv
}

Write-Host "Running database migrations..."
& ".venv\Scripts\alembic.exe" upgrade head

Write-Host "Starting FastAPI server on http://127.0.0.1:8000 ..."
& ".venv\Scripts\uvicorn.exe" app.main:app --reload --host 127.0.0.1 --port 8000
