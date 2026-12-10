# Lightweight production status & monitoring check (Windows PowerShell 5.1)
param(
    [string]$ComposeFile = "compose.prod.yaml",
    [string]$EnvFile = ".env.prod",
    [string]$HealthUrl = "https://127.0.0.1:8443/api/health"
)

$ErrorActionPreference = "Continue"
$RepoRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

Write-Host "=== Container Status ==="
docker compose -f $ComposeFile --env-file $EnvFile ps

Write-Host "`n=== Container Resources ==="
docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}"

Write-Host "`n=== Database Growth & Partition Health ==="
docker compose -f $ComposeFile --env-file $EnvFile exec -T postgres psql -U sjit_fleet -d sjit_fleet -c "SELECT count(*) AS telemetry_rows, (SELECT count(*) FROM telemetry_history_default) AS default_part_rows, (SELECT count(*) FROM latest_positions) AS active_buses, pg_size_pretty(pg_database_size('sjit_fleet')) AS db_size FROM telemetry_history;"

Write-Host "`n=== Latest Backup ==="
$BackupDir = Join-Path $RepoRoot "backups"
if (Test-Path $BackupDir) {
    Get-ChildItem $BackupDir -Filter "sjit_fleet_*.dump" | Sort-Object LastWriteTime -Descending | Select-Object -First 3 Name, Length, LastWriteTime
} else {
    Write-Host "No backups directory yet."
}

Write-Host "`n=== Disk Free ==="
Get-PSDrive -PSProvider FileSystem | Select-Object Name, @{N="FreeGB";E={[math]::Round($_.Free/1GB,2)}}

Write-Host "`n=== Health Endpoint ($HealthUrl) ==="
curl.exe -k -s $HealthUrl
Write-Host ""
