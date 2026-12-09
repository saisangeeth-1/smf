# SJIT Smart Fleet Management — Production Backend (B1)

FastAPI + Uvicorn + SQLAlchemy 2.0 (async) + Psycopg 3 + Alembic + PostgreSQL/PostGIS backend for SJIT Smart Fleet Management.

> **Milestone B1 scope:** PostgreSQL + PostGIS service, async SQLAlchemy engine/pool, Alembic migrations (`buses`, `devices`, `telemetry_history`, `latest_positions`), idempotent development seed (`120` buses/devices), `/api/health` readiness check, and optional `pgadmin` `tools` profile. MQTT ingestion is not implemented yet (`mqtt: "not_configured"`).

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
