#!/usr/bin/env bash
set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yaml}"
EXECUTE_PRUNE="${EXECUTE_PRUNE:-false}"

docker compose -f "${COMPOSE_FILE}" exec -T backend python -m app.db.maintenance ensure-partitions
if [[ "${EXECUTE_PRUNE}" == "true" ]]; then
  docker compose -f "${COMPOSE_FILE}" exec -T backend python -m app.db.maintenance prune --execute
else
  docker compose -f "${COMPOSE_FILE}" exec -T backend python -m app.db.maintenance prune
fi

DEFAULT_COUNT="$(docker compose -f "${COMPOSE_FILE}" exec -T postgres psql -U "${POSTGRES_USER:-sjit_fleet}" -d "${POSTGRES_DB:-sjit_fleet}" -t -A -c "SELECT count(*) FROM telemetry_history_default;" | tr -d '[:space:]')"
echo "telemetry_history_default_rows=${DEFAULT_COUNT}"
if [[ "${DEFAULT_COUNT}" -gt 0 ]]; then
  echo "WARNING: Unexpected rows in telemetry_history_default (${DEFAULT_COUNT}). Inspect timestamps." >&2
fi
