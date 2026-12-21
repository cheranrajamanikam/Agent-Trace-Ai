# Start AgentTrace AI frontend on Windows 11 (PowerShell)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location "$Root\frontend"

if (-not (Test-Path "node_modules")) {
    Write-Host "Installing npm dependencies..."
    npm install
}

Write-Host "Starting Vite dev server on http://127.0.0.1:5173 ..."
npm run dev -- --host 127.0.0.1 --port 5173
