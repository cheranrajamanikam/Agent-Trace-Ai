# Run AgentTrace AI Python SDK example agents against a running backend.
param(
    [Parameter(Mandatory=$true)]
    [string]$ApiKey,
    [string]$Endpoint = "http://127.0.0.1:8000"
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Py = "$Root\backend\.venv\Scripts\python.exe"
if (-not (Test-Path $Py)) {
    $Py = "python"
}

$env:AGENTTRACE_API_KEY = $ApiKey
$env:AGENTTRACE_ENDPOINT = $Endpoint

Write-Host "1/3 Running customer_support_agent.py ..."
& $Py "$Root\sdk\examples\customer_support_agent.py"

Write-Host "2/3 Running failing_research_agent.py ..."
try {
    & $Py "$Root\sdk\examples\failing_research_agent.py"
} catch {
    Write-Host "Expected failure captured and sent to AgentTrace."
}

Write-Host "3/3 Running compare_v1_v2_agents.py ..."
& $Py "$Root\sdk\examples\compare_v1_v2_agents.py"

Write-Host "Done! Open Trace Explorer at http://127.0.0.1:5173/traces"
