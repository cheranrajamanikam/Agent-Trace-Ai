# AgentTrace AI — First-Time Local Setup (Windows 11 PowerShell)
# Does NOT install or modify global system packages.
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

Write-Host "`n=== AgentTrace AI Setup ===" -ForegroundColor Cyan

# 1. Verify required global tools
foreach ($tool in @("node", "npm", "python")) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        Write-Host "ERROR: '$tool' is not installed or not on PATH." -ForegroundColor Red
        switch ($tool) {
            "node" { Write-Host "Install Node.js 20+ LTS from https://nodejs.org/" }
            "npm" { Write-Host "Reinstall Node.js 20+ LTS from https://nodejs.org/" }
            "python" { Write-Host "Install Python 3.11+ from https://www.python.org/downloads/ (check 'Add Python to PATH')." }
        }
        exit 1
    }
}

Write-Host "Node:   $(node --version)"
Write-Host "npm:    $(npm --version)"
Write-Host "Python: $(python --version)"

# 2. Safely bootstrap .env from .env.example (never overwrite existing credentials)
if (-not (Test-Path "$Root\.env")) {
    if (Test-Path "$Root\.env.example") {
        Copy-Item "$Root\.env.example" "$Root\.env"
        Write-Host "Created .env from .env.example." -ForegroundColor Green
    } else {
        Write-Host "WARNING: .env.example not found; skipping .env creation." -ForegroundColor Yellow
    }
} else {
    Write-Host ".env already exists (preserved untouched)."
}

# 3. Create backend virtual environment & install Python deps + editable SDK
$VenvPy = "$Root\backend\.venv\Scripts\python.exe"
$VenvPip = "$Root\backend\.venv\Scripts\pip.exe"
$VenvAlembic = "$Root\backend\.venv\Scripts\alembic.exe"

if (-not (Test-Path $VenvPy)) {
    Write-Host "`nCreating Python virtual environment at backend\.venv ..." -ForegroundColor Cyan
    python -m venv "$Root\backend\.venv"
}

Write-Host "`nInstalling backend Python dependencies..." -ForegroundColor Cyan
& $VenvPip install --upgrade pip
& $VenvPip install -r "$Root\backend\requirements.txt"
& $VenvPip install --quiet setuptools wheel
& $VenvPip install --no-build-isolation --no-deps -e "$Root\sdk"

# 4. Install frontend npm dependencies
Write-Host "`nInstalling frontend npm dependencies..." -ForegroundColor Cyan
Set-Location "$Root\frontend"
if (Test-Path "package-lock.json") {
    npm ci
} else {
    npm install
}

# 5. Apply database migrations (SQLite auto-initializes if configured)
Set-Location "$Root\backend"
Write-Host "`nRunning database migrations (alembic upgrade head)..." -ForegroundColor Cyan
& $VenvAlembic upgrade head

Set-Location $Root
Write-Host "`nSetup complete! Start AgentTrace AI anytime with:" -ForegroundColor Green
Write-Host "  npm run dev" -ForegroundColor White
