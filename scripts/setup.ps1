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
function Invoke-Checked {
    param(
        [string]$Label,
        [scriptblock]$Command
    )
    & $Command
    if ($LASTEXITCODE -ne 0) {
        Write-Host "ERROR: $Label failed with exit code $LASTEXITCODE." -ForegroundColor Red
        exit $LASTEXITCODE
    }
}

$VenvDir = "$Root\backend\.venv"
$VenvPy = "$VenvDir\Scripts\python.exe"
$VenvPipExe = "$VenvDir\Scripts\pip.exe"

if (Test-Path $VenvDir) {
    $venvHealthy = $false
    if ((Test-Path $VenvPy) -and (Test-Path $VenvPipExe)) {
        $prevEap = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        & $VenvPy -m pip --version *> $null
        $pyPipExit = $LASTEXITCODE
        & $VenvPipExe --version *> $null
        $exePipExit = $LASTEXITCODE
        $ErrorActionPreference = $prevEap
        if ($pyPipExit -eq 0 -and $exePipExit -eq 0) {
            $venvHealthy = $true
        }
    }
    if (-not $venvHealthy) {
        Write-Host "`nDetected broken or relocated virtual environment at backend\.venv. Recreating..." -ForegroundColor Yellow
        Remove-Item -Recurse -Force $VenvDir
    }
}

if (-not (Test-Path $VenvPy)) {
    Write-Host "`nCreating Python virtual environment at backend\.venv ..." -ForegroundColor Cyan
    Invoke-Checked "Create virtual environment" { python -m venv $VenvDir }
}

Write-Host "`nInstalling backend Python dependencies..." -ForegroundColor Cyan
Invoke-Checked "Upgrade pip" { & $VenvPy -m pip install --upgrade pip }
Invoke-Checked "Install backend requirements" { & $VenvPy -m pip install -r "$Root\backend\requirements.txt" }
Invoke-Checked "Install setuptools and wheel" { & $VenvPy -m pip install --quiet --upgrade "setuptools>=68.0" wheel }

$prevEap = $ErrorActionPreference
$ErrorActionPreference = "Continue"
& $VenvPy -m pip show agenttrace *> $null
$hasLegacyAgentTrace = ($LASTEXITCODE -eq 0)
$ErrorActionPreference = $prevEap
if ($hasLegacyAgentTrace) {
    Invoke-Checked "Remove legacy agenttrace distribution" { & $VenvPy -m pip uninstall -y agenttrace }
}

Invoke-Checked "Install editable SDK" { & $VenvPy -m pip install --no-build-isolation --no-deps -e "$Root\sdk" }

# 4. Install frontend npm dependencies
Write-Host "`nInstalling frontend npm dependencies..." -ForegroundColor Cyan
Set-Location "$Root\frontend"
if (Test-Path "package-lock.json") {
    Invoke-Checked "npm ci (frontend)" { npm ci }
} else {
    Invoke-Checked "npm install (frontend)" { npm install }
}

# 5. Apply database migrations (SQLite auto-initializes if configured)
Set-Location "$Root\backend"
Write-Host "`nRunning database migrations (alembic upgrade head)..." -ForegroundColor Cyan
Invoke-Checked "Database migrations (alembic upgrade head)" { & $VenvPy -m alembic upgrade head }

Set-Location $Root
Write-Host "`nSetup complete! Start AgentTrace AI anytime with:" -ForegroundColor Green
Write-Host "  npm run dev" -ForegroundColor White
