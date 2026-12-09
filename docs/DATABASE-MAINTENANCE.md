# SJIT Smart Fleet Management — Database Maintenance Guide (B6.1)

Exact Windows PowerShell 5.1 commands for partition maintenance, 60-day retention pruning, and binary PostgreSQL backup/recovery without embedding credentials in scripts or logs.

---

## 1. Daily Partition Maintenance

Pre-create daily UTC partitions (`telemetry_history_YYYY_MM_DD`) and safely migrate any overlapping rows out of `telemetry_history_default`:

```powershell
cd D:\SMF
docker compose exec -T backend python -m app.db.maintenance ensure-partitions --days-ahead 7
```

- Idempotent: re-running skips existing partitions and migrates `0` rows.
- Unexpectedly old or far-future device `fix_time` values outside created daily partitions fall safely into `telemetry_history_default`.

---

## 2. Configurable 60-Day Retention Pruning

### Dry-Run (Default — Safe Inspection)

```powershell
cd D:\SMF
docker compose exec -T backend python -m app.db.maintenance prune --retention-days 60
```

### Explicit Destructive Execution

Only drops daily partitions whose entire UTC day is strictly older than `now - retention_days`. Never deletes `buses`, `devices`, `latest_positions`, or `telemetry_history_default`:

```powershell
cd D:\SMF
docker compose exec -T backend python -m app.db.maintenance prune --retention-days 60 --execute
```

### Production Scheduling
- Run `ensure-partitions --days-ahead 7` and `prune --retention-days 60 --execute` once daily at `00:15 UTC` via a `systemd` timer or `cron` job on the college server (or Windows Task Scheduler in local testing).

---

## 3. Backup and Recovery (PowerShell 5.1 Safe)

> **Important PowerShell 5.1 note:** Do **not** use `>` (`Out-File`) to redirect binary `pg_dump -Fc` output on Windows PowerShell 5.1, as PowerShell re-encodes stdout as UTF-16 and corrupts the archive. Write the dump inside the container and copy it out with `docker cp`.

### Create Binary Custom Backup

```powershell
cd D:\SMF
New-Item -ItemType Directory -Force -Path D:\SMF\backups | Out-Null
$stamp = Get-Date -Format "yyyyMMdd_HHmmss"

docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB" -f /tmp/sjit_fleet.dump'
docker cp sjit-fleet-postgres:/tmp/sjit_fleet.dump "D:\SMF\backups\sjit_fleet_$stamp.dump"
docker compose exec -T postgres rm -f /tmp/sjit_fleet.dump
```

### Verify Restore into a Disposable Database (Never Overwrites `sjit_fleet`)

```powershell
docker cp "D:\SMF\backups\sjit_fleet_$stamp.dump" sjit-fleet-postgres:/tmp/restore.dump
docker compose exec -T postgres sh -c '
  psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "DROP DATABASE IF EXISTS sjit_fleet_restore_test;" -c "CREATE DATABASE sjit_fleet_restore_test;" &&
  pg_restore -U "$POSTGRES_USER" -d sjit_fleet_restore_test --no-owner /tmp/restore.dump &&
  psql -U "$POSTGRES_USER" -d sjit_fleet_restore_test -t -A -c "SELECT count(*) FROM buses; SELECT count(*) FROM devices; SELECT count(*) FROM telemetry_history; SELECT count(*) FROM latest_positions;" &&
  psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "DROP DATABASE IF EXISTS sjit_fleet_restore_test;" &&
  rm -f /tmp/restore.dump
'
```
