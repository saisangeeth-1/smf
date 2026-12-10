# SJIT Smart Fleet Management — Database Design (B1)

## 1. Schema Overview & Relationships

```text
buses (1) ────── (1) devices
  │                     │
  ├── (1) latest_positions
  └── (N) telemetry_history [RANGE partitioned by fix_time]
```

### `buses`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `bus_id` | `VARCHAR(64)` | `PRIMARY KEY` | Stable ID (`BUS_001`) |
| `registration` | `VARCHAR(32)` | `UNIQUE, NOT NULL` | Vehicle registration (`TN-09-SJ-0001`) |
| `route_name` | `VARCHAR(128)` | `NOT NULL` | Route label for `GET /api/buses` |
| `display_name` | `VARCHAR(128)` | `NOT NULL` | Admin UI display name |
| `is_active` | `BOOLEAN` | `NOT NULL, DEFAULT true` | Active fleet flag |
| `is_dev_seed` | `BOOLEAN` | `NOT NULL, DEFAULT false` | Distinguishes dev seed rows from real fleet |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | UTC creation time |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | UTC update time |

### `devices`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `device_id` | `VARCHAR(64)` | `PRIMARY KEY` | Hardware ID (`DEV_001`) |
| `bus_id` | `VARCHAR(64)` | `FK -> buses.bus_id (RESTRICT), UNIQUE, NOT NULL` | 1:1 assigned bus |
| `is_active` | `BOOLEAN` | `NOT NULL, DEFAULT true` | Active hardware flag |
| `is_dev_seed` | `BOOLEAN` | `NOT NULL, DEFAULT false` | Distinguishes dev seed rows |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | UTC creation time |

### `telemetry_history` *(Partitioned by `RANGE (fix_time)`)*
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `BIGINT` | `IDENTITY, PK (id, fix_time)` | Composite PK required by PostgreSQL partitioning |
| `fix_time` | `TIMESTAMPTZ` | `PK (id, fix_time), NOT NULL` | GNSS fix timestamp (UTC) |
| `received_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Server receive timestamp (UTC) |
| `schema_version` | `SMALLINT` | `NOT NULL, CHECK (>= 1)` | Telemetry contract version |
| `bus_id` | `VARCHAR(64)` | `FK -> buses.bus_id (RESTRICT), NOT NULL` | Bus reference |
| `device_id` | `VARCHAR(64)` | `FK -> devices.device_id (RESTRICT), NOT NULL` | Device reference |
| `sequence` | `INTEGER` | `NOT NULL, CHECK (>= 0)` | Device packet counter |
| `latitude` | `DOUBLE PRECISION` | `NOT NULL, CHECK (-90..90)` | WGS84 latitude |
| `longitude` | `DOUBLE PRECISION` | `NOT NULL, CHECK (-180..180)` | WGS84 longitude |
| `speed_kmh` | `DOUBLE PRECISION` | `NOT NULL, CHECK (0..200)` | Speed in km/h |
| `heading_deg` | `DOUBLE PRECISION` | `NOT NULL, CHECK (0..360)` | Heading in degrees |
| `gps_valid` | `BOOLEAN` | `NOT NULL` | GNSS validity flag |
| `location` | `GEOGRAPHY(POINT, 4326)` | `NOT NULL, GIST` | Synchronized from `(longitude, latitude)` |

*Additional constraint:* `CHECK (NOT (latitude = 0 AND longitude = 0))` rejects `(0, 0)` null-island coordinates.

### `latest_positions`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `bus_id` | `VARCHAR(64)` | `FK -> buses.bus_id (RESTRICT), PRIMARY KEY` | Guarantees one row per bus |
| `device_id` | `VARCHAR(64)` | `FK -> devices.device_id (RESTRICT), NOT NULL` | Reporting device |
| `schema_version`, `sequence`, `latitude`, `longitude`, `speed_kmh`, `heading_deg`, `gps_valid` | Same as `telemetry_history` | Same `CHECK` constraints | Latest accepted reading |
| `fix_time` | `TIMESTAMPTZ` | `NOT NULL` | Latest GNSS fix time (UTC) |
| `received_at` | `TIMESTAMPTZ` | `NOT NULL` | Latest server contact time (UTC) |
| `location` | `GEOGRAPHY(POINT, 4326)` | `NOT NULL, GIST` | Synchronized from `(longitude, latitude)` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Row update time |

---

## 2. Index Strategy

- `buses`: `PK(bus_id)`, `UNIQUE(registration)`
- `devices`: `PK(device_id)`, `UNIQUE(bus_id)`
- `telemetry_history`: `PK(id, fix_time)`, `BTREE(bus_id, fix_time)` for per-bus time-range history queries, `GIST(location)` for spatial queries
- `latest_positions`: `PK(bus_id)` for fast snapshot reads (`GET /api/positions/latest`), `GIST(location)` for spatial queries

---

## 3. Timestamp Strategy

- All timestamp columns use PostgreSQL `TIMESTAMPTZ` (stored in UTC).
- `fix_time` records the GNSS fix clock; `received_at` records server ingestion time. Both are kept separate per `AGENTS.md` Section 4.

---

## 4. PostGIS Usage & Coordinate Consistency

- `location` uses `GEOGRAPHY(POINT, 4326)` for meter-accurate spatial distance calculations.
- ORM models use SQLAlchemy `before_insert` / `before_update` event listeners to populate `location` from `POINT(longitude latitude)` (`SRID=4326`).
- Core SQL bulk/upsert paths in `TelemetryIngestor` (`insert(TelemetryHistory)` and `pg_insert(LatestPosition).on_conflict_do_update(...)`) bypass ORM listeners, so they explicitly pass `make_point_wkt(longitude, latitude)` (`WKTElement`) to keep `latitude`/`longitude` and `location` consistent across both ORM and Core SQL writes.

---

## 5. Partitioning & 60-Day Retention Strategy

- `telemetry_history` is partitioned by `RANGE (fix_time)` with daily UTC child partitions (`telemetry_history_YYYY_MM_DD`) managed idempotently by `app/db/maintenance.py` (`ensure-partitions` + `prune`).
- When creating a daily partition, any overlapping rows in `telemetry_history_default` are moved inside a transaction (`LOCK TABLE ... IN SHARE UPDATE EXCLUSIVE MODE` + `WITH moved AS (DELETE ... RETURNING *)`).
- **Retention basis evaluation (`fix_time` vs `received_at`)**:
  - `received_at` (server-generated UTC) is immune to GNSS RTC skew or uninitialized `1970`/`2000` device clocks, making it safer as a long-term partition/retention key.
  - B6.1 preserves `RANGE (fix_time)` to avoid a destructive schema rebuild now; switching to `RANGE (received_at)` should be evaluated before 20M+ rows accumulate.
- Retention pruning defaults to `dry_run=True`; `--execute` is required to drop expired daily partitions (`retention_days=60`). `buses`, `devices`, `latest_positions`, and `telemetry_history_default` are never dropped.

## 5.1 Query Performance (`EXPLAIN ANALYZE` on 3,353 History / 120 Latest Rows)

- `latest_positions ORDER BY bus_id`: `Seq Scan` (`0.132 ms`).
- `telemetry_history WHERE bus_id = 'BUS_001' ORDER BY fix_time DESC LIMIT 100`: `Index Scan Backward` / `Bitmap Index Scan` via `ix_telemetry_history_bus_fix_time` (`0.437 ms`).
- Cross-fleet time-range `SELECT count(*) FROM telemetry_history WHERE fix_time >= ... AND fix_time < ...`: PostgreSQL pruned 9/10 partitions and scanned only `telemetry_history_2026_12_09` (`0.522 ms`).
- *Note*: These timings reflect the 3,353-row development dataset, not 20.7M rows; a small `BRIN(fix_time)` index may be added later if intra-day cross-fleet scans (~345k rows/day) justify it.

## 5.2 Ingestion Reliability Review (Without Redis)

- **MQTT acknowledgement timing**: `paho-mqtt` `2.1.0` sends `PUBACK` (QoS 1) immediately on `on_message` return before async DB commit. Paho supports `manual_ack_set(True)` + `client.acknowledge(mid)`, which could defer `PUBACK` until DB commit, but requires matching `max_inflight_messages` and redelivery handling.
- **Persistent sessions**: Switching from `clean_session=True` to `clean_session=False` with a fixed `client_id` lets Mosquitto buffer QoS 1 packets across backend restarts.
- **Overflow & DB outage**: `TelemetryIngestor` uses `asyncio.Queue(maxsize=2000)` (~83s at 24/s), drops newest on overflow (`queue_dropped`), and rolls back failed DB transactions. Minimal future hardening without Redis: `clean_session=False` + manual `PUBACK` after DB commit (or a local SQLite/disk spool during extended DB outages) once embedded duplicate semantics are finalized.

---

## 6. Estimated Storage Requirements (60-Day Retention)

- **Rate**: `120 buses × (1 reading / 5s) × 4 hours/day × 60 days = 20,736,000 rows`.
- **Row + Index Estimate**:
  - Raw tuple + heap overhead (~130–160 bytes/row): `~2.7–3.3 GB`
  - Partitioned indexes (`PK(id, fix_time)`, `BTREE(bus_id, fix_time)`, `GIST(location)`): `~1.8–2.7 GB`
  - **Total 60-day estimate**: **`~4.5–6.0 GB`** (excluding WAL/backups).

---

## 7. Migration & Seed Commands (Windows PowerShell 5.1)

From `D:\SMF`:

```powershell
# Apply migrations inside the backend container
docker compose exec backend alembic upgrade head

# Check current revision and history
docker compose exec backend alembic current
docker compose exec backend alembic history

# Run idempotent development seed (120 buses + 120 devices, no telemetry)
docker compose exec backend python -m app.db.seed
```

---

## 8. pgAdmin Connection Instructions (Optional `tools` Profile)

```powershell
# Start pgAdmin on localhost:5050
docker compose --profile tools up -d pgadmin

# Stop pgAdmin after inspection to conserve WSL memory
docker compose stop pgadmin
```

1. Open `http://127.0.0.1:5050` and log in with `PGADMIN_DEFAULT_EMAIL` / `PGADMIN_DEFAULT_PASSWORD` from `.env.example` (`admin@sjit-fleet.org` / `pgadmin_dev`).
2. Add Server:
   - **Host name/address**: `postgres` *(Compose service hostname on `sjit_fleet_net`)*
   - **Port**: `5432`
   - **Maintenance database**: `sjit_fleet`
   - **Username**: `sjit_fleet`
   - **Password**: `sjit_fleet_dev`

---

## 9. Backup & Recovery Considerations

- PostgreSQL data persists in the named Docker volume `postgres_data` (never use `docker compose down -v` on development or production data).
- Logical backups can be taken via `docker compose exec -T postgres pg_dump -U sjit_fleet -Fc sjit_fleet > backup.dump` and restored with `pg_restore`.

---

## 10. Outstanding MCU Sequence Identity Decision

- `telemetry_history` deliberately has **no** `UNIQUE(device_id, sequence)` constraint so an MCU reboot resetting `sequence` back to `1` never fails at the database constraint layer.
- `API-CONTRACT.md` section 2 still specifies `Duplicate (device_id + sequence) -> ignore` without comparing `fix_time`. Before B3 ingestion is implemented, backend and embedded teams must confirm whether exact duplicate detection should compare `(device_id, sequence, fix_time)` or `(device_id, sequence)` with `fix_time <= stored.fix_time`.
- **B6.2 update**: Migration `0002_payload_hash_admin` added `payload_hash` (`VARCHAR(64)`) to `telemetry_history` and `latest_positions` plus `admin_users` (`id`, `username`, `password_hash`, `is_active`, `token_version`, `created_at`, `last_login_at`). No `UNIQUE(device_id, sequence)` constraint is applied, preserving future MCU reboot disambiguation.
