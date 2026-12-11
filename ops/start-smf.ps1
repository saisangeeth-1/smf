[CmdletBinding()]
param(
    [switch]$Metro,
    [ValidateSet(0, 10, 30, 60, 120)][int]$SimulatorBuses = 0
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$runtime = Join-Path $repo '.smf-run'

function Wait-Endpoint([string]$url, [string]$name) {
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        try {
            $response = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2
            if ($response.StatusCode -eq 200) { Write-Host "$name ready"; return }
        } catch {
            Start-Sleep -Seconds 2
        }
    }
    throw "$name did not become ready at $url. Check the service logs."
}

function Start-LocalApp([string]$name, [string]$file, [string]$arguments, [string]$directory, [int]$port) {
    $entry = Join-Path $runtime "$name.json"
    if (Test-Path -LiteralPath $entry) {
        $saved = Get-Content -LiteralPath $entry -Raw | ConvertFrom-Json
        $current = Get-Process -Id $saved.pid -ErrorAction SilentlyContinue
        if ($current -and "$($current.StartTime.ToUniversalTime().Ticks)" -eq $saved.started) {
            Write-Host "$name already managed (PID $($current.Id))"
            return
        }
    }
    if ($port -and (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)) {
        Write-Warning "$name port $port is already in use. Its current owner was left running."
        return
    }
    $params = @{
        FilePath = $file; ArgumentList = $arguments; WorkingDirectory = $directory
        WindowStyle = 'Hidden'; PassThru = $true
        RedirectStandardOutput = (Join-Path $runtime "$name.log")
        RedirectStandardError = (Join-Path $runtime "$name-error.log")
    }
    $process = Start-Process @params
    @{ pid = $process.Id; started = "$($process.StartTime.ToUniversalTime().Ticks)" } |
        ConvertTo-Json | Set-Content -LiteralPath $entry -Encoding ASCII
    Write-Host "$name started (PID $($process.Id))"
}

Push-Location $repo
try {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Docker Desktop was not found.' }
    docker info --format '{{.ServerVersion}}' 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Start Docker Desktop and wait for its Linux engine, then retry.' }
    docker compose up -d --no-build postgres mosquitto backend
    if ($LASTEXITCODE -ne 0) { throw 'Docker Compose could not start the existing images.' }
    Wait-Endpoint 'http://127.0.0.1:8000/api/health' 'Backend dependencies'
    docker compose ps

    New-Item -ItemType Directory -Path $runtime -Force | Out-Null
    $node = (Get-Command node.exe).Source
    Start-LocalApp 'web' $node 'node_modules/vite/bin/vite.js --mode laptop --host 127.0.0.1 --port 5173 --strictPort' (Join-Path $repo 'web') 5173
    Wait-Endpoint 'http://127.0.0.1:5173/' 'Web dashboard'
    if ($Metro) {
        Start-LocalApp 'metro' $node 'node_modules/expo/bin/cli start --localhost --port 8081' (Join-Path $repo 'mobile') 8081
        Wait-Endpoint 'http://127.0.0.1:8081/status' 'Metro'
    }
    if ($SimulatorBuses) {
        $python = Join-Path $repo 'simulator\.venv\Scripts\python.exe'
        if (-not (Test-Path -LiteralPath $python)) { throw 'The existing simulator virtual environment is missing.' }
        $oldUser = $env:MQTT_PUBLISHER_USER
        $oldPassword = $env:MQTT_PUBLISHER_PASSWORD
        try {
            $env:MQTT_PUBLISHER_USER = docker compose exec -T mosquitto sh -c 'printf "%s" "$MQTT_PUBLISHER_USER"'
            if ($LASTEXITCODE -ne 0) { throw 'Cannot read the configured simulator account.' }
            $env:MQTT_PUBLISHER_PASSWORD = docker compose exec -T mosquitto sh -c 'printf "%s" "$MQTT_PUBLISHER_PASSWORD"'
            if ($LASTEXITCODE -ne 0 -or -not $env:MQTT_PUBLISHER_PASSWORD) { throw 'The simulator password is unavailable.' }
            $arguments = "-u simulator/mqtt_publisher.py --buses $SimulatorBuses --host 127.0.0.1 --port 8883 --tls --ca-certs mosquitto/certs/ca.crt"
            Start-LocalApp 'simulator' $python $arguments $repo 0
        } finally {
            $env:MQTT_PUBLISHER_USER = $oldUser
            $env:MQTT_PUBLISHER_PASSWORD = $oldPassword
        }
    } else {
        Write-Host 'Simulator not requested.'
    }
} finally {
    Pop-Location
}
