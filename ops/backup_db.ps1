# Automated PostgreSQL custom-format backup & retention (Windows PowerShell 5.1)
param(
    [string]$ContainerName = "sjit-fleet-prod-postgres",
    [string]$DbUser = "sjit_fleet",
    [string]$DbName = "sjit_fleet",
    [int]$KeepDays = 14,
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$BackupDir = Join-Path $RepoRoot "backups"
if (-not (Test-Path $BackupDir)) {
    New-Item -ItemType Directory -Path $BackupDir | Out-Null
}

$Timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd_HHmmss")
$OutFile = Join-Path $BackupDir "sjit_fleet_${Timestamp}.dump"

if ($DryRun) {
    Write-Host "[DRY-RUN] Would run pg_dump -Fc in $ContainerName -> $OutFile"
} else {
    cmd /c "docker exec $ContainerName pg_dump -U $DbUser -d $DbName -Fc > `"$OutFile`""
    if ($LASTEXITCODE -ne 0) {
        throw "pg_dump failed with exit code $LASTEXITCODE"
    }
    $SizeKB = [math]::Round((Get-Item $OutFile).Length / 1024, 1)
    Write-Host "Backup written: $OutFile (${SizeKB} KB)"
}

$Cutoff = (Get-Date).AddDays(-$KeepDays)
$Expired = Get-ChildItem -Path $BackupDir -Filter "sjit_fleet_*.dump" | Where-Object { $_.LastWriteTime -lt $Cutoff }
foreach ($File in $Expired) {
    if ($DryRun) {
        Write-Host "[DRY-RUN] Would delete expired backup: $($File.FullName)"
    } else {
        Remove-Item $File.FullName -Force
        Write-Host "Deleted expired backup: $($File.Name)"
    }
}
