# SJIT Smart Fleet Management — Production Backend (B0–B6.2)

FastAPI + Uvicorn + SQLAlchemy 2.0 (async) + Psycopg 3 + Alembic + PostgreSQL/PostGIS backend for SJIT Smart Fleet Management.

> **Milestones B0–B6.2 scope:** PostgreSQL + PostGIS, Eclipse Mosquitto (authenticated QoS 1, topic ACLs, local TLS 8883), reliable manual-ack `TelemetryIngestor`, Argon2id + HttpOnly JWT admin authentication, protected REST/WS endpoints (`/api/buses`, `/api/buses/{bus_id}`, `/api/positions/latest`, `/ws/telemetry`), public `/api/health`, and daily partition/60-day retention maintenance (`app/db/maintenance.py`). See `docs/BACKEND-INTEGRATION.md`, `docs/DATABASE-MAINTENANCE.md`, and `docs/SECURITY-AND-RELIABILITY.md`.

## Windows PowerShell 5.1 — Docker Compose (Recommended)

From repository root `D:\SMF`:

```powershell
# Generate local dev TLS certificates for Mosquitto port 8883 (outside Git)
.\mosquitto\certs\generate_dev_certs.ps1

# Validate Compose configuration
docker compose config

# Start PostgreSQL + PostGIS, Mosquitto, and backend
docker compose up -d --build

# Apply Alembic migrations
docker compose exec -T backend alembic upgrade head

# Seed 120 development buses and 120 devices (idempotent, no telemetry seeded)
docker compose exec -T backend python -m app.db.seed

# Provision an administrator account (prompts interactively for password)
docker compose exec backend python -m app.db.provision_admin --username sjit_admin

# Check status and logs
docker compose ps
docker compose logs -f backend
```

Verify endpoints:
- Health: `http://127.0.0.1:8000/api/health`
- Swagger UI: `http://127.0.0.1:8000/docs`

### Optional pgAdmin (`tools` profile)

```powershell
docker compose --profile tools up -d pgadmin
# Open http://127.0.0.1:5050 and connect to host `postgres`, port `5432`, db `sjit_fleet`
docker compose stop pgadmin
```

Stop services (preserves `postgres_data` and `mosquitto_data` volumes):

```powershell
docker compose down
```

## Running Tests

Run unit + real PostgreSQL/PostGIS integration tests inside the Compose network:

```powershell
docker run --rm --user root --network smf_sjit_fleet_net -v "${PWD}/backend:/app" smf-backend sh -c "pip install --no-cache-dir -q -r requirements-dev.txt && pytest -v"
```
