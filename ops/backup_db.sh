#!/usr/bin/env bash
set -euo pipefail

# Automated PostgreSQL custom-format backup & retention (Ubuntu / cron)
CONTAINER_NAME="${CONTAINER_NAME:-sjit-fleet-prod-postgres}"
DB_USER="${POSTGRES_USER:-sjit_fleet}"
DB_NAME="${POSTGRES_DB:-sjit_fleet}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
DRY_RUN="${DRY_RUN:-false}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
BACKUP_DIR="${REPO_ROOT}/backups"
mkdir -p "${BACKUP_DIR}"

STAMP="$(date -u +%Y%m%d_%H%M%S)"
OUT_FILE="${BACKUP_DIR}/sjit_fleet_${STAMP}.dump"

if [[ "${DRY_RUN}" == "true" ]]; then
  echo "[DRY-RUN] Would run pg_dump -Fc in ${CONTAINER_NAME} -> ${OUT_FILE}"
else
  docker exec "${CONTAINER_NAME}" pg_dump -U "${DB_USER}" -d "${DB_NAME}" -Fc > "${OUT_FILE}"
  echo "Backup written: ${OUT_FILE} ($(du -h "${OUT_FILE}" | cut -f1))"
fi

if [[ "${DRY_RUN}" == "true" ]]; then
  find "${BACKUP_DIR}" -name 'sjit_fleet_*.dump' -type f -mtime "+${KEEP_DAYS}" -print
else
  find "${BACKUP_DIR}" -name 'sjit_fleet_*.dump' -type f -mtime "+${KEEP_DAYS}" -delete
fi
