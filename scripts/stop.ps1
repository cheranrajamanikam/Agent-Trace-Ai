# Stop AgentTrace AI local services listening on ports 8000 (backend) and 5173 (frontend).
$ErrorActionPreference = "SilentlyContinue"
$Ports = @(8000, 5173)
$Stopped = @()

foreach ($Port in $Ports) {
    $Conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    if ($Conns) {
        $Pids = $Conns | Select-Object -ExpandProperty OwningProcess -Unique
        foreach ($ProcId in $Pids) {
            if ($ProcId -and $ProcId -ne 0) {
                $Proc = Get-Process -Id $ProcId -ErrorAction SilentlyContinue
                if ($Proc) {
                    $Name = $Proc.ProcessName
                    taskkill /PID $ProcId /T /F 2>$null | Out-Null
                    $Stopped += "Port $Port -> PID $ProcId ($Name)"
                }
            }
        }
    }
}

if ($Stopped.Count -eq 0) {
    Write-Host "No running AgentTrace services found on ports 8000 or 5173." -ForegroundColor Yellow
} else {
    Write-Host "Stopped AgentTrace services:" -ForegroundColor Green
    $Stopped | ForEach-Object { Write-Host "  - $_" }
}
