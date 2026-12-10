# Daily partition maintenance, 60-day retention (dry-run default), and default-partition monitor
param(
    [string]$ComposeFile = "compose.prod.yaml",
    [string]$EnvFile = ".env.prod",
    [switch]$ExecutePrune
)

$ErrorActionPreference = "Stop"

docker compose -f $ComposeFile --env-file $EnvFile exec -T backend python -m app.db.maintenance ensure-partitions
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if ($ExecutePrune) {
    docker compose -f $ComposeFile --env-file $EnvFile exec -T backend python -m app.db.maintenance prune --execute
} else {
    docker compose -f $ComposeFile --env-file $EnvFile exec -T backend python -m app.db.maintenance prune
}
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$DefaultCount = (docker compose -f $ComposeFile --env-file $EnvFile exec -T postgres psql -U sjit_fleet -d sjit_fleet -t -A -c "SELECT count(*) FROM telemetry_history_default;").Trim()
Write-Host "telemetry_history_default_rows=$DefaultCount"
if ([int]$DefaultCount -gt 0) {
    Write-Warning "Unexpected rows detected in telemetry_history_default ($DefaultCount). Inspect timestamps before pruning."
}
