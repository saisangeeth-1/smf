[CmdletBinding()]
param([switch]$KeepDocker)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$runtime = Join-Path $repo '.smf-run'

foreach ($name in 'simulator', 'metro', 'web') {
    $entry = Join-Path $runtime "$name.json"
    if (-not (Test-Path -LiteralPath $entry)) { continue }
    $saved = Get-Content -LiteralPath $entry -Raw | ConvertFrom-Json
    $current = Get-Process -Id $saved.pid -ErrorAction SilentlyContinue
    if ($current -and "$($current.StartTime.ToUniversalTime().Ticks)" -eq $saved.started) {
        # Python virtual environments and Metro can launch child processes.
        taskkill.exe /PID $current.Id /T /F | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Could not stop $name (PID $($current.Id))." }
        Write-Host "$name stopped"
    }
    Remove-Item -LiteralPath $entry
}
if (-not $KeepDocker) {
    Push-Location $repo
    try {
        docker compose stop backend mosquitto postgres
        if ($LASTEXITCODE -ne 0) { throw 'Docker Compose could not stop the stack.' }
        docker compose ps -a
    } finally { Pop-Location }
}
