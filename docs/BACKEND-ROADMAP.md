# SJIT Smart Fleet Management — Production Backend Roadmap (B0–B9)

## 1. Agreed Technology Stack

| Layer | Choice | Notes |
|---|---|---|
| Language / Runtime | Python 3.13 | Slim container base (`python:3.13.3-slim`) |
| HTTP / WebSocket API | FastAPI + Uvicorn | Async REST + `/ws/telemetry`, OpenAPI `/docs` |
| Validation & Config | Pydantic v2 + Pydantic Settings | Telemetry contract & env-based settings |
| Database | PostgreSQL + PostGIS | Telemetry, bus registry, route geometry |
| DB Driver / ORM / Migrations | Psycopg 3 + SQLAlchemy + Alembic | Versioned schema migrations |
| Device Broker & Client | Eclipse Mosquitto + Paho MQTT | Device-to-backend telemetry ingestion (JSON) |
| Containers & Admin | Docker Compose + pgAdmin | Local/server orchestration & DB inspection |
| Reverse Proxy / TLS | Nginx + TLS | Termination for HTTPS/WSS in deployment |
| Testing | Pytest + `httpx` | Unit, integration, and regression tests |

> **Deferred by design:** Redis and Redis Pub/Sub are deliberately deferred until single-instance async in-memory fanout is outgrown.

---

## 2. Confirmed Requirements vs. Architectural Assumptions

### Confirmed Requirements
- Target scale: **120 buses**, reporting every **5 seconds** (~24 readings/sec sustained).
- Retention: **60-day telemetry retention** in PostgreSQL/PostGIS.
- Existing frontend contract (`docs/API-CONTRACT.md`):
  - `GET /api/health`
  - `GET /api/buses`, `GET /api/buses/{id}`
  - `GET /api/positions/latest`
  - `WS /ws/telemetry` (`position` + optional `heartbeat`)
- Status & validation rules: `schema_version=1`, coordinate/speed/heading bounds, `gps_valid: false` position preservation, `fix_time` ordering, `received_at` added server-side.
- Standalone `simulator/` remains an isolated test harness and is **not** copied into `backend/`.

### Architectural Assumptions (Subject to Review)
- Single FastAPI backend container handles both REST/WebSocket clients and MQTT ingestion worker (or co-located async task) for 120 buses without Redis Pub/Sub.
- PostgreSQL + PostGIS partitioning or indexed time-series table + scheduled 60-day pruning job satisfies retention without external TSDB plugins unless benchmarks require TimescaleDB.
- Device-to-broker MQTT topics follow a structured pattern such as `sjit/fleet/v1/{bus_id}/telemetry` (to be finalized with embedded team in B4).

---

## 3. Proposed Architecture

```text
[STM32 + GNSS + A7672S] ──(MQTT / JSON)──> [Eclipse Mosquitto]
                                                   │
                                           (Paho MQTT Client)
                                                   ▼
[Admin Dashboard (React)] <──(HTTPS / WSS)── [Nginx + TLS] ──> [FastAPI + Uvicorn]
                                                                       │
                                                          (SQLAlchemy + Psycopg 3)
                                                                       ▼
                                                             [PostgreSQL + PostGIS]
```

---

## 4. Milestones (B0–B9)

- **B0 — Production Backend Foundation** *(Completed)*: Separate `backend/` package, Pydantic Settings, structured stdout logging, CORS, `GET /api/health`, `/docs`, `Dockerfile` (non-root user), root `compose.yaml`, `.env.example`, automated tests, and roadmap docs.
- **B1 — PostgreSQL + PostGIS + Alembic Foundation** *(Completed)*: `postgis/postgis:17-3.5` + optional `pgadmin` (`tools` profile) in `compose.yaml`, async SQLAlchemy 2.0 + Psycopg 3 bounded pool, GeoAlchemy2 models (`buses`, `devices`, partitioned `telemetry_history`, `latest_positions`), Alembic `0001_initial_fleet_schema` with PostGIS, idempotent 120-bus/device dev seed, and DB-aware `/api/health` (`200` ok / `503` degraded).
- **B2 — Mosquitto Broker & MQTT Client** *(Completed)*: `eclipse-mosquitto:2.0.20` (authenticated, `allow_anonymous false`, QoS 1), `paho-mqtt==2.1.0` (`CallbackAPIVersion.VERSION2` + `loop.call_soon_threadsafe`), `sjit/fleet/{bus_id}/telemetry` topic validation, and standalone `simulator/mqtt_publisher.py` (`1/10/30/60/120` buses).
- **B3 — Telemetry Ingestion Service** *(Completed)*: Bounded `asyncio.Queue(maxsize=2000)` worker, Pydantic contract validation, `buses`/`devices` verification, isolated duplicate rule, out-of-order rejection, `gps_valid=false` coordinate preservation, Core SQL `telemetry_history` insert, atomic `latest_positions` upsert, and transaction rollback/recovery.
- **B4 — Production REST API** *(Completed)*: `GET /api/health` (DB + MQTT readiness), `GET /api/buses`, `GET /api/buses/{bus_id}`, and `GET /api/positions/latest` (including `schema_version`, no position fabrication).
- **B5 — Live WebSocket Telemetry Fanout** *(Completed)*: `/ws/telemetry` with bounded per-client queues (`maxsize=256`), committed-only `position` broadcasts, `10s` `heartbeat` frames, and deterministic disconnect cleanup.
- **B6.1 — Database Retention & Reliability Hardening** *(Completed)*: Daily `telemetry_history_YYYY_MM_DD` partitions (`app/db/maintenance.py`), safe `telemetry_history_default` migration, configurable 60-day retention (dry-run default, `--execute` for drops), verified binary `pg_dump`/`pg_restore` backup/recovery (`docs/DATABASE-MAINTENANCE.md`), `EXPLAIN ANALYZE` query checks, and ingestion reliability review without Redis.
- **B6.2 — Telemetry Reliability & Security Hardening** *(Completed)*: Paho manual acks after DB commit + persistent session + generation guard, `payload_hash` + `admin_users` migration (`0002_payload_hash_admin`), Mosquitto topic ACLs + local TLS listener (`8883`), Argon2id + HttpOnly JWT admin auth (`app.db.provision_admin`, login rate limiting, protected REST/WS, minimal live-mode login UI), and `docs/SECURITY-AND-RELIABILITY.md`.
- **B7 — Full Backend Stress Testing & Reliability Verification** *(Completed)*: Reliability audit & fixes (`MqttTelemetryClient.reconnect()` on DB recovery, `max_queue_depth`, WebSocket/logout `Origin` validation), 30-minute 120-bus TLS endurance (`43,200/43,200` reconciled), 9 fault-recovery tests, 100k/1M disposable DB benchmarks, security & live browser verification, and `docs/BACKEND-BENCHMARK.md`.
- **B8 — Nginx + TLS + Production Compose Profile** *(Completed)*: `compose.prod.yaml`, multi-stage React + Nginx HTTPS/WSS proxy, TLS-only Mosquitto `8883`, fail-fast production `Settings` validation, active WS revocation on logout/expiry, automated `ops/` backup/maintenance/monitoring scripts, and `DEPLOYMENT-GUIDE.md`, `PRODUCTION-CHECKLIST.md`, `OPERATIONS-GUIDE.md`, `FINAL-SYSTEM-REPORT.md`.
- **B9 — End-to-End Integration & Endurance Verification**: Verify frontend + backend + Mosquitto + PostgreSQL/PostGIS at 120 buses (~24 readings/s) and STM32/A7672S hardware integration.

---

## 5. Unresolved API Contract Decisions (`docs/API-CONTRACT.md`)

1. **Sequence reuse after MCU reboot**: Section 2 specifies `Duplicate (device_id + sequence) -> ignore`, which rejects a rebooted device reusing the exact same `sequence` (e.g., `1 -> 1`) even with a newer `fix_time`. Requires backend/embedded sign-off on comparing `fix_time`.
2. **Missing `schema_version` in examples**: `GET /api/positions/latest` example omits `schema_version`, while Section 1 requires it.
3. **`GET /api/buses` response shape**:bare JSON array (`BusMetadata[]`) vs object envelope.
4. **WebSocket `/ws/telemetry` & `heartbeat`**: Marked `[CONFIRM]` in Section 4.
5. **Authentication mechanism**: Deferred to B7 (`[CONFIRM]` in Section 4).
6. **Future `fix_time` threshold (> 5 min)**: Marked `[CONFIRM]` in Section 2.

---

## 6. Windows PowerShell 5.1 Operations (B0)

From `D:\SMF`:

```powershell
# Validate Compose configuration
docker compose config

# Build and start backend in background
docker compose up -d --build

# Check container status and health
docker compose ps

# Follow backend logs
docker compose logs -f backend

# Stop backend
docker compose down
```
