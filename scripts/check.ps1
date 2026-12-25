# Diagnostic check for AgentTrace AI local development prerequisites.
$ErrorActionPreference = "Continue"
$Root = Split-Path -Parent $PSScriptRoot
$Issues = 0

function Check-Item($Label, $Ok, $Detail, $Hint) {
    if ($Ok) {
        Write-Host "[OK]   $Label — $Detail" -ForegroundColor Green
    } else {
        Write-Host "[FAIL] $Label — $Detail" -ForegroundColor Red
        if ($Hint) { Write-Host "       Fix: $Hint" -ForegroundColor Yellow }
        $script:Issues++
    }
}

Write-Host "`n=== AgentTrace AI Environment Check ===" -ForegroundColor Cyan

# Global tools
$node = Get-Command node -ErrorAction SilentlyContinue
Check-Item "Node.js" ($null -ne $node) $(if ($node) { node --version } else { "not found" }) "Install Node.js 20+ LTS from https://nodejs.org/"

$npm = Get-Command npm -ErrorAction SilentlyContinue
Check-Item "npm" ($null -ne $npm) $(if ($npm) { npm --version } else { "not found" }) "Reinstall Node.js from https://nodejs.org/"

$py = Get-Command python -ErrorAction SilentlyContinue
Check-Item "Python" ($null -ne $py) $(if ($py) { python --version } else { "not found" }) "Install Python 3.11+ from https://www.python.org/downloads/"

# Env file
$envExists = Test-Path "$Root\.env"
$envExExists = Test-Path "$Root\.env.example"
if ($envExists) {
    Check-Item ".env" $true "found" ""
} elseif ($envExExists) {
    Write-Host "[INFO] .env — missing (will be auto-created from .env.example on 'npm run dev')" -ForegroundColor Yellow
} else {
    Check-Item ".env" $false "both .env and .env.example are missing" "Restore .env.example from Git"
}

# Backend venv + packages
$VenvPy = "$Root\backend\.venv\Scripts\python.exe"
Check-Item "Backend venv" (Test-Path $VenvPy) $(if (Test-Path $VenvPy) { $VenvPy } else { "missing" }) "Run 'npm run setup'"

if (Test-Path $VenvPy) {
    & $VenvPy -c "import fastapi, uvicorn, sqlalchemy, alembic, agenttrace, failtape" 2>$null
    Check-Item "Python deps & SDK" ($LASTEXITCODE -eq 0) $(if ($LASTEXITCODE -eq 0) { "fastapi, uvicorn, sqlalchemy, alembic, agenttrace, failtape" } else { "missing packages" }) "Run 'npm run setup'"

    & $VenvPy -m alembic --version *> $null
    Check-Item "Alembic CLI" ($LASTEXITCODE -eq 0) $(if ($LASTEXITCODE -eq 0) { "python -m alembic working" } else { "broken or missing" }) "Run 'npm run setup'"
}

# Frontend node_modules
$FeDeps = Test-Path "$Root\frontend\node_modules\vite\bin\vite.js"
Check-Item "Frontend deps" $FeDeps $(if ($FeDeps) { "frontend\node_modules installed" } else { "missing" }) "Run 'npm run setup'"

# Port availability
foreach ($Port in @(8000, 5173)) {
    $Conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($Conn) {
        Write-Host "[WARN] Port $Port — in use by PID $($Conn.OwningProcess)" -ForegroundColor Yellow
    } else {
        Write-Host "[OK]   Port $Port — available" -ForegroundColor Green
    }
}

# Database check
$DbUrl = "sqlite:///./agenttrace.db"
if ($envExists) {
    $line = Get-Content "$Root\.env" | Where-Object { $_ -match "^DATABASE_URL=" } | Select-Object -First 1
    if ($line) { $DbUrl = ($line -split "=", 2)[1].Trim() }
}
if ($DbUrl -match "^postgres") {
    $uri = [Uri]($DbUrl -replace "^postgresql\+[^:]+://", "postgresql://")
    $port = if ($uri.Port -gt 0) { $uri.Port } else { 5432 }
    $tcp = Test-NetConnection -ComputerName $uri.Host -Port $port -InformationLevel Quiet -WarningAction SilentlyContinue
    Check-Item "Database (PostgreSQL)" $tcp "$($uri.Host):$port" "Start PostgreSQL or Docker Desktop ('docker compose up -d db')"
} else {
    Check-Item "Database (SQLite)" $true "$DbUrl (auto-initialized)" ""
}

Write-Host ""
if ($Issues -eq 0) {
    Write-Host "All checks passed! Run 'npm run dev' to start AgentTrace AI." -ForegroundColor Green
    exit 0
} else {
    Write-Host "$Issues issue(s) found. Fix the items above and retry." -ForegroundColor Red
    exit 1
}
