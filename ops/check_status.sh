#!/usr/bin/env bash
set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yaml}"
HEALTH_URL="${HEALTH_URL:-https://127.0.0.1/api/health}"

echo "=== Container Status ==="
docker compose -f "${COMPOSE_FILE}" ps

echo ""
echo "=== Container Resources ==="
docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}"

echo ""
echo "=== Database Growth & Partition Health ==="
docker compose -f "${COMPOSE_FILE}" exec -T postgres psql -U "${POSTGRES_USER:-sjit_fleet}" -d "${POSTGRES_DB:-sjit_fleet}" -c "SELECT count(*) AS telemetry_rows, (SELECT count(*) FROM telemetry_history_default) AS default_part_rows, (SELECT count(*) FROM latest_positions) AS active_buses, pg_size_pretty(pg_database_size('${POSTGRES_DB:-sjit_fleet}')) AS db_size FROM telemetry_history;"

echo ""
echo "=== Disk Usage ==="
df -h .

echo ""
echo "=== Health Endpoint (${HEALTH_URL}) ==="
curl -k -s "${HEALTH_URL}"
echo ""
