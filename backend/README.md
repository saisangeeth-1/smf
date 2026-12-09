# SJIT Smart Fleet Management — Production Backend (B1)

FastAPI + Uvicorn + SQLAlchemy 2.0 (async) + Psycopg 3 + Alembic + PostgreSQL/PostGIS backend for SJIT Smart Fleet Management.

> **Milestones B0–B6.1 scope:** PostgreSQL + PostGIS, Eclipse Mosquitto (authenticated QoS 1), async `TelemetryIngestor`, REST endpoints (`/api/health`, `/api/buses`, `/api/buses/{bus_id}`, `/api/positions/latest`), `/ws/telemetry` WebSocket fanout, and daily partition/60-day retention maintenance (`app/db/maintenance.py`). See `docs/BACKEND-INTEGRATION.md` and `docs/DATABASE-MAINTENANCE.md`.

## Windows PowerShell 5.1 — Docker Compose (Recommended)

From repository root `D:\SMF`:

```powershell
# Validate Compose configuration
docker compose config

# Start PostgreSQL + PostGIS and backend
docker compose up -d --build

# Apply Alembic migrations
docker compose exec -T backend alembic upgrade head

# Seed 120 development buses and 120 devices (idempotent, no telemetry seeded)
docker compose exec -T backend python -m app.db.seed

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

Stop services (preserves `postgres_data` volume):

```powershell
docker compose down
```

## Running Tests

Run unit + real PostgreSQL/PostGIS integration tests inside the Compose network:

```powershell
docker compose run --rm --no-deps --user root -v "D:\SMF\backend\tests:/app/tests:ro" backend sh -c "pip install -q pytest==8.3.5 httpx==0.28.1 && pytest -v"
```
