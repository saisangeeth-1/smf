# SJIT Smart Fleet Management — Operations & Maintenance Guide (B8)

## 1. Automated Database Maintenance & Scheduling
- **Scripts**:
  - `ops/db_maintenance.ps1` (Windows) / `ops/db_maintenance.sh` (Ubuntu):
    1. Creates daily `telemetry_history_YYYY_MM_DD` partitions (`PARTITION_DAYS_AHEAD=7`).
    2. Runs 60-day retention (`prune` dry-run by default; pass `-ExecutePrune` / `EXECUTE_PRUNE=true` in scheduled production jobs).
    3. Monitors `telemetry_history_default` row count and warns if `> 0` (never silently deletes unexpected timestamps).
  - `ops/backup_db.ps1` (Windows) / `ops/backup_db.sh` (Ubuntu):
    1. Runs `pg_dump -Fc` to `backups/sjit_fleet_YYYYMMDD_HHMMSS.dump` (supports `-DryRun` / `DRY_RUN=true`).
    2. Retains backups for `14` days (`-KeepDays` / `BACKUP_KEEP_DAYS`).
- **Ubuntu `cron` example (run daily at 01:00 UTC & 01:15 UTC)**:
  ```cron
  0 1 * * * cd /opt/smf && EXECUTE_PRUNE=true ./ops/db_maintenance.sh >> /var/log/smf-maint.log 2>&1
  15 1 * * * cd /opt/smf && ./ops/backup_db.sh >> /var/log/smf-backup.log 2>&1
  ```

---

## 2. Off-Server Backup Copy & Disaster Recovery
- **Off-server copy**: Sync `backups/*.dump` nightly to institutional NAS/off-site storage via `rsync -avz --remove-source-files` or `scp` over SSH.
- **Restore procedure**:
  ```bash
  # Restore into a clean target database
  docker exec sjit-fleet-prod-postgres psql -U sjit_fleet -d postgres -c "CREATE DATABASE sjit_fleet_restored;"
  docker exec -i sjit-fleet-prod-postgres pg_restore -U sjit_fleet -d sjit_fleet_restored --no-owner < backups/sjit_fleet_YYYYMMDD_HHMMSS.dump
  ```

---

## 3. Lightweight Monitoring & Troubleshooting
Run `.\ops\check_status.ps1` (Windows) or `./ops/check_status.sh` (Ubuntu) to inspect:
- Container health (`postgres`, `mosquitto`, `backend`, `nginx`) and `docker stats --no-stream`.
- `/api/health`: `dependencies.database`, `dependencies.mqtt`, `ws_clients`, `ingest.*`, `ingest_queue_depth`, `mqtt_ack_sent`, `mqtt_ack_skipped_stale`.
- Database row counts, `telemetry_history_default` count, `pg_database_size`, latest backup file, and host disk space.

### Common Issues
- **`503 Service Unavailable` from `/api/health`**: Check `dependencies.database` or `dependencies.mqtt` in health JSON and inspect `docker compose -f compose.prod.yaml logs --tail=50 backend`.
- **Browser `4401` WebSocket close**: Expected after `POST /api/auth/logout`, JWT expiration, or untrusted `Origin`. Sign in again.
- **Rows in `telemetry_history_default`**: Indicates a device sent a `fix_time` outside pre-created daily partitions; inspect timestamps before manual migration or pruning.
