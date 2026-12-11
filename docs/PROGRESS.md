# PROGRESS.md

The agent updates this file after finishing each milestone. Work in order; do not skip ahead.

## Milestones

### M0 — Project setup
- [ ] Git repo created, `AGENTS.md`, `docs/API-CONTRACT.md`, `docs/PROGRESS.md` committed
- [x] Vite + React + TypeScript (strict) scaffolded in `web/`
- [x] Tailwind configured with college colours and Inter font
- [x] ESLint, `typecheck`, `test` scripts working

### M1 — Map and mock data
- [x] Zod telemetry schema and types (`src/types/telemetry.ts`)
- [x] `FleetDataSource` interface + mock implementation (10 buses on 1-2 demo routes)
- [x] Zustand `fleetStore` holds latest reading per bus
- [x] MapLibre map (OpenFreeMap) initialised once
- [x] Buses drawn from a GeoJSON source, rotated by heading, coloured by status

### M2 — Fleet UI
- [x] `status.ts` with thresholds in one config + Vitest tests
- [x] Summary cards: total / moving / stopped / stale / offline
- [x] Searchable bus list with status badge and "last seen"
- [x] Bus details panel (speed, GPS validity, fix time, contact time, route)
- [x] Follow-bus toggle (map only recentres when on)
- [x] Connection indicator in header

### M2.5 — Route visuals
- [x] Route colours and GeoJSON exposed via `FleetDataSource`
- [x] Planned route lines layer with white casing and selection highlight
- [x] Capped 30-point trail buffer per bus + Vitest tests
- [x] Route colour dots in bus list and details panel
- [x] Map legend with route colours, status colours, and "Show routes" toggle

### M3 — Data correctness
- [x] Reject invalid coordinates/speeds/headings
- [x] Ignore duplicates and out-of-order readings (Vitest tests)
- [x] `gps_valid: false` does not move the marker
- [x] Bus list and details still work if map tiles fail
- [x] Smooth marker movement between updates (visual only)

### M3.5 — Quick wins
- [x] Follow mode turns off on manual map drag, zoom, or rotate
- [x] Tabular numbers (`tabular-nums`) on numeric telemetry, ages, and counts
- [x] Clickable summary card filter pills filtering list and map
- [x] "Fit all buses" button on the map
- [x] Copy coordinates (`lat, lon`) button in details panel
- [x] Zoom-aware `bus_id` labels with style font and collision hiding

### M3.6 — Demo controls
- [x] Observable runtime mock settings (fleet size, faults, playback speed, network drop)
- [x] Header "Mock feed" button opening "Demo controls" popover (mock mode only)
- [x] Fleet size selector (10 / 30 / 60 / 120) syncing store, trails, and map
- [x] Fault toggles, 20s network drop, 1x/2x/5x playback speed, and Reset
- [x] Live stats inside popover (readings/sec, dropped counters, bus count)
- [x] Vitest tests for bus scaling and reset + 120-bus responsiveness check

### M3.7 — Alerts
- [x] Pure alert detection module (`src/utils/alerts.ts`) with transition rules, 60s cooldown, and disabled overspeed config
- [x] Vitest tests for transitions, no repeats, cooldown, recovery, overspeed disabled, and no first-eval alerts
- [x] Store alerts (newest first, cap 100, unread count) and grouped/capped toasts
- [x] Header bell button with unread badge and accessible alerts popover
- [x] Bottom-left auto-dismissing toasts for stale/offline alerts

### M4 — Live backend integration
- [x] REST client: `/api/positions/latest`, `/api/buses`
- [x] WebSocket client with backoff reconnect and snapshot reload
- [x] Live/mock switch via config
- [x] Test with standalone simulator at 120 buses

#### M4.1 — REST API Client and Response Validation
- **Completed**:
  - Added `VITE_API_BASE_URL` configuration in `web/.env.example` and `web/src/services/apiConfig.ts` (`getApiBaseUrl`, `buildApiUrl`, `DEFAULT_REQUEST_TIMEOUT_MS`), keeping mock mode as default with zero secrets.
  - Extended `web/src/types/telemetry.ts` with `serverTimeSchema`, `busMetadataSchema`, `busMetadataListSchema`, `positionsSnapshotEnvelopeSchema`, and `LatestPositionsSnapshot`.
  - Implemented `web/src/services/restClient.ts` (`createRestClient`, `ApiClientError`) using native `fetch` and `AbortController` for `GET /api/health`, `GET /api/buses`, and `GET /api/positions/latest`, with timeout, cancellation, HTTP/network/JSON/validation error handling, and per-entry snapshot validation.
  - Added `web/tests/restClient.test.ts` (11 Vitest tests with mocked `fetch`; total suite: 8 files, 40 tests passing).
- **Files created/modified**:
  - Created: `web/.env.example`, `web/src/services/apiConfig.ts`, `web/src/services/restClient.ts`, `web/tests/restClient.test.ts`
  - Modified: `web/src/types/telemetry.ts`, `docs/PROGRESS.md`
- **API contract ambiguities**:
  - `GET /api/positions/latest` example item omits `schema_version` even though Section 1 lists `schema_version` as required; `telemetryReadingSchema` keeps `schema_version` required per Section 1 (needs backend confirmation).
  - `GET /api/buses` specifies an item shape without explicitly stating whether the response is a bare JSON array (`BusMetadata[]`) or an envelope; client validates a bare JSON array.
  - `GET /api/health` does not specify a response body; client checks HTTP `response.ok` only.
  - `fix_time` > 5 minutes in the future rejection (`[CONFIRM]` in Section 2) is not yet enforced client-side pending backend/GNSS clock confirmation.
- **Remaining integration requirements**:
  - M4.2: WebSocket client (`/ws/telemetry`) with exponential backoff reconnect and snapshot reload.
  - M4.3: Live `FleetDataSource` implementation wiring `restClient` + WebSocket client + `DATA_SOURCE_MODE` config switch and `server_time` clock offset.
  - M4.4: 120-bus testing with the standalone `simulator/`.

#### M4.2 — WebSocket Client, Reconnection and Feed Reliability
- **Completed**:
  - Added `WS_TELEMETRY_PATH` and `buildWebSocketUrl` in `web/src/services/apiConfig.ts` (`http:`/`https:` -> `ws:`/`wss:`, relative URL fallback via `location`).
  - Added `wsPositionMessageSchema`, `wsHeartbeatMessageSchema`, and `wsMessageSchema` in `web/src/types/telemetry.ts`, reusing `telemetryReadingSchema` and `serverTimeSchema`.
  - Implemented `web/src/services/wsClient.ts` (`createWsClient`, `RECONNECT_BACKOFF_MS`, `WsConnectionState`, `WsDiagnostics`):
    - Single active socket per client with epoch-based stale-callback guarding.
    - Exponential backoff (`1s, 2s, 4s, 8s, 16s`, capped at `30s`), reset on recovery, and no retry on intentional disconnect/dispose.
    - REST snapshot recovery on open/reconnect via `restClient.getLatestPositions`, bounded buffering (`maxBufferSize: 500`) during snapshot load with controlled recovery on overflow, and cancellation of obsolete snapshot requests on close.
    - 30-second feed inactivity watchdog (`feedStale` / `onFeedWarningChange`) separate from vehicle GPS/offline status and socket connection state.
  - Added `web/tests/wsClient.test.ts` (11 Vitest tests with `MockWebSocket` and fake timers; total suite: 9 files, 51 tests passing).
- **Files created/modified**:
  - Created: `web/src/services/wsClient.ts`, `web/tests/wsClient.test.ts`
  - Modified: `web/src/services/apiConfig.ts`, `web/src/types/telemetry.ts`, `docs/PROGRESS.md`
- **Remaining API contract ambiguities**:
  - WebSocket URL `/ws/telemetry` and message envelopes are marked `[CONFIRM]` in `API-CONTRACT.md` section 4.
  - Whether the backend actually sends `heartbeat` frames is an open question; the 30s watchdog therefore raises a feed warning without disconnecting the socket.
  - `position.data` references `positions[]`, whose example omits `schema_version`; `telemetryReadingSchema` keeps `schema_version` required per section 1.
- **Remaining integration requirements**:
  - M4.3: Live `FleetDataSource` implementation connecting `restClient` + `wsClient` + `server_time` clock offset to the dashboard via `DATA_SOURCE_MODE`.
  - M4.4: 120-bus testing with standalone `simulator/`.

#### M4.3 — LiveFleetDataSource and Mock/Live Integration
- **Completed**:
  - Added validated `VITE_DATA_SOURCE=mock|live` configuration (`parseDataSourceMode` in `web/src/services/apiConfig.ts`, defaulting to `mock`), updated `web/.env.example`, and added `!.env.example` to `.gitignore` so `.env.example` can be tracked while `.env` / `.env.local` remain ignored.
  - Implemented `LiveFleetDataSource` (`web/src/services/liveFleetDataSource.ts`) composing `createRestClient` (for `GET /api/buses` metadata) and `createWsClient` (for `/ws/telemetry`, snapshot recovery, bounded buffering, exponential backoff reconnect, and 30s feed inactivity watchdog), propagating `server_time` clock offset and returning `[]` for `getRoutes()` (real route geometry is outside MVP).
  - Updated `FleetDataSource` (`web/src/services/FleetDataSource.ts`), `fleetStore.ts`, `ConnectionIndicator.tsx`, and `App.tsx` to support both `mock` and `live` modes through one central config switch (`DATA_SOURCE_MODE`), showing live connection states (`connecting`, `connected`, `reconnecting`, `disconnected`) and a distinct `Feed stale` warning while hiding mock demo controls in live mode.
  - Added `web/tests/liveDataSource.test.ts` (5 Vitest tests; total suite: 10 files, 56 tests passing).
- **Files created/modified**:
  - Created: `web/src/services/liveFleetDataSource.ts`, `web/tests/liveDataSource.test.ts`
  - Modified: `.gitignore`, `web/.env.example`, `web/src/services/apiConfig.ts`, `web/src/services/FleetDataSource.ts`, `web/src/stores/fleetStore.ts`, `web/src/components/ConnectionIndicator.tsx`, `web/src/App.tsx`, `docs/PROGRESS.md`
- **Unresolved API contract issues**:
  - Device reboot sequence reset vs duplicate detection: `API-CONTRACT.md` states `sequence` may reset on reboot and `fix_time` is the ordering key, while `evaluateIngest` checks `device_id + sequence` exact equality against the stored reading (a rebooted device reusing the exact last `sequence` with a newer `fix_time` would be treated as duplicate unless `fix_time` is also compared or `sequence` resets to a lower value than the previous high).
  - `GET /api/positions/latest` example omits `schema_version`, `GET /api/buses` array vs envelope is implicit, and `/ws/telemetry` + `heartbeat` remain `[CONFIRM]`.
- **Remaining integration requirements**:
  - M4.4: Standalone `simulator/` and 120-bus live integration testing.

#### M4.3.1 — Final Frontend UI/UX Redesign
- **Completed**:
  - Implemented map-first administration shell with collapsible `Sidebar` (`web/src/components/Sidebar.tsx`: SJIT Smart Fleet branding, Live Tracking, Alerts, Map settings, system/feed status pill, mobile drawer) and `Header` (`web/src/components/Header.tsx`: `SJIT Smart Fleet Management` / `St. Joseph's Institute of Technology`, `ConnectionIndicator` + `DemoControlsPopover`, light/dark theme toggle, `AlertsBell`, generic `Transport Admin` badge).
  - Implemented persistent light/dark theme support (`web/src/hooks/useTheme.ts`, `web/src/index.css`) with OpenFreeMap `liberty` / `dark` style switching in `FleetMap.tsx` via `style.load` without recreating the `Map` instance or duplicating event listeners.
  - Preserved optional `registration` metadata from `GET /api/buses` in `LiveFleetDataSource` and `fleetStore.ts` (`busRegistrations`) without modifying `API-CONTRACT.md` or inventing registration numbers.
  - Redesigned `SummaryCards.tsx` (compact 2-row 5-card filter layout), `BusList.tsx` (filtered count, search by bus ID/route/available registration, status dot + label, route badge, speed, last contact), `FleetMap.tsx` (selected marker halo layer, top-left `Fit all` / `Hide routes` pill, expand-map control, responsive `MapLegend`), and `BusDetailsPanel.tsx` (floating bottom-right desktop card / compact mobile bottom panel with speed, heading, GPS/device health, timestamps, coordinates, sequence `#`, `Follow bus`, and `Copy location`).
  - Updated `DemoControlsPopover.tsx` to compute a 5-second rolling average for `readings/s` (~24/s for 120 buses at 1x speed).
- **Files created/modified**:
  - Created: `web/src/hooks/useTheme.ts`, `web/src/components/Sidebar.tsx`, `web/src/components/Header.tsx`, `web/src/features/fleet/statusMeta.ts`
  - Modified: `web/src/index.css`, `web/src/App.tsx`, `web/src/components/ui/Card.tsx`, `web/src/components/ui/Button.tsx`, `web/src/components/ui/Input.tsx`, `web/src/components/AlertsBell.tsx`, `web/src/components/AlertToasts.tsx`, `web/src/components/ConnectionIndicator.tsx`, `web/src/components/DemoControlsPopover.tsx`, `web/src/features/fleet/BusStatusBadge.tsx`, `web/src/features/fleet/SummaryCards.tsx`, `web/src/features/fleet/BusList.tsx`, `web/src/features/tracking/BusDetailsPanel.tsx`, `web/src/maps/mapConfig.ts`, `web/src/maps/MapLegend.tsx`, `web/src/maps/FleetMap.tsx`, `web/src/services/FleetDataSource.ts`, `web/src/services/liveFleetDataSource.ts`, `web/src/stores/fleetStore.ts`, `web/tests/liveDataSource.test.ts`, `AGENTS.md`, `docs/PROGRESS.md`

#### M4.4 — Standalone Simulator and Integration Test Server
- **Completed**:
  - Created standalone Python FastAPI + Uvicorn simulator in `simulator/` (`requirements.txt`, `models.py`, `engine.py`, `app.py`, `README.md`, `tests/test_simulator.py`).
  - Simulates `1, 10, 30, 60, or 120` buses (default `120`) reporting every `5.0s` with staggered phases (~24 readings/sec at 120 buses) on Chennai routes, matching `telemetryReadingSchema` (`schema_version`, `sequence`, `gps_valid`, `fix_time`, server-added `received_at`).
  - Implemented documented REST endpoints (`GET /api/health`, `GET /api/buses`, `GET /api/buses/{id}`, `GET /api/positions/latest`) and `/ws/telemetry` with multi-client bounded queues (`maxsize=256`), 10-second `heartbeat` frames, local dev CORS, and `127.0.0.1:8080` binding.
  - Maintained canonical in-memory `latest_positions` rejecting invalid, duplicate (`device_id` + `sequence`), and older `fix_time` packets while supporting sequence resets with newer `fix_time`.
  - Added configurable fault scenarios (all disabled by default): `duplicate_packet`, `out_of_order_packet`, `invalid_coordinates`, `gps_failure`, `device_silence`, `ws_disconnection`, `snapshot_failure`, `snapshot_delay_ms`, and `sequence_reset`.
  - Verified with `pytest` (11/11 passing), frontend `typecheck`/`lint`/`vitest` (56/56 passing)/`build`, and live browser smoke test (`VITE_DATA_SOURCE=live`, `VITE_API_BASE_URL=http://localhost:8080`) confirming REST snapshot load, bus registration metadata, and live WebSocket movement, then restored mock mode.
- **Files created/modified**:
  - Created: `simulator/requirements.txt`, `simulator/models.py`, `simulator/engine.py`, `simulator/app.py`, `simulator/tests/test_simulator.py`, `simulator/README.md`
  - Modified: `.gitignore`, `docs/PROGRESS.md`
- **API contract ambiguities**:
  - `GET /api/positions/latest` example in `API-CONTRACT.md` omits `schema_version` while Section 1 marks it required; simulator includes `schema_version: 1` in both snapshot items and WebSocket `position.data`.
  - `GET /api/buses` returns a bare JSON array (`BusMetadata[]`) to match `restClient.ts`; backend sign-off should confirm array vs envelope.
  - `GET /api/health` body shape is unspecified in `API-CONTRACT.md`; simulator returns `{ status, bus_count, ws_clients, server_time }`.
  - `LiveFleetDataSource.getRoutes()` returns `[]` in MVP (planned route geometry is After MVP), so live mode renders buses without route polylines.

#### M4.5 — External Fleet Stress Testing and Fault Recovery
- **Completed**:
  - Added bfcache `pageshow` reconnection in `web/src/services/wsClient.ts` so navigating Back/Forward after `pagehide` cleanup restores the WebSocket connection cleanly.
  - Added test-only fault controls in `simulator/models.py` and `simulator/app.py`: `feed_silence` (suppresses broadcasts/heartbeats for >30s feed-stale testing) and `POST /sim/burst` (synchronized 120-message burst).
  - Ran 10-minute (600.04s) sustained 120-bus load measurement on `127.0.0.1:8089`: `14,452` emitted/accepted (`0` rejected), `14,401` WS positions delivered (`24.000/s`), `60` heartbeats, `120` buses maintained, `1.2%` avg CPU (`7.219s` CPU time), private memory `39.10 MB -> 39.21 MB`.
  - Verified live browser fault recovery & lifecycle (`http://localhost:4173/` -> `http://127.0.0.1:8089`): forced WS drop recovery (`1.61s`), temporary `503` snapshot failure retry & recovery (`3.58s`, no mock fallback), slow 1.5s snapshot + 120-bus burst (`2.56s`), >30s `feed_silence` `Feed stale` warning & recovery, MapLibre canvas stability (`detached: false`), and back/forward navigation (`ws_clients === 1`).
  - Added regression tests in `simulator/tests/test_stress_and_faults.py` (total `16` pytest tests passing), `web/tests/wsClient.test.ts`, and `web/tests/ingestRules.test.ts` (total `60` Vitest tests passing across `10` files).
- **Files created/modified**:
  - Created: `simulator/tests/test_stress_and_faults.py`
  - Modified: `simulator/models.py`, `simulator/app.py`, `web/src/services/wsClient.ts`, `web/tests/wsClient.test.ts`, `web/tests/ingestRules.test.ts`, `docs/PROGRESS.md`
- **Contract-level ambiguity confirmed**:
  - Reusing the exact same `sequence` (e.g., `1 -> 1` on device reboot) with a strictly newer `fix_time` is rejected as `duplicate` by both `evaluateIngest` and `FleetSimulator.ingest_reading` because `API-CONTRACT.md` section 2 specifies `Duplicate (device_id + sequence) -> ignore` without comparing `fix_time`. Requires backend/embedded sign-off before changing.

#### M5 — Final MVP Acceptance and Hardening
- **Completed**:
  - **30-Minute Endurance (`1800.03 s`, 120 buses, 5s interval)**: `43,248` emitted/accepted (`0` rejected), `43,247` WS positions delivered (`24.026/s`), `180` heartbeats, `120/120` buses maintained, `0.99%` avg Uvicorn CPU (`17.843 s`), private memory `37.84 MB -> 37.84 MB` (`0.00 MB` net delta).
  - **Outstanding Reliability & Browser Compatibility**: Verified GPS-invalid (`BUS_004` `Stale GPS` -> recovery), >60s silence (`BUS_005` `Stale GPS` -> `Offline` -> recovery), backend shutdown/restart recovery (`GET /api/positions/latest` re-fetch `200`, `120` buses preserved, recovery alerts), registration search, status filters, `Follow bus`, `Alerts`, `Expand map`, `Light/Dark` theme, mobile `390x844` layout, and Edge (`msedge.exe` headless DOM) rendering.
  - **Security & Configuration Audit**: Verified `0` secrets/tokens in `web/dist/assets/*.js`, only `web/.env.example` tracked in Git (`.env*` and `.venv/` ignored), simulator bound to `127.0.0.1`, and fault controls isolated under `/sim/*`.
  - **Documentation**: Created `docs/DEMO-GUIDE.md` and `docs/MVP-REPORT.md`; updated `docs/PROGRESS.md` with all 6 outstanding API contract issues (`sequence` reuse after reboot, missing `schema_version` in examples, `GET /api/buses` array vs envelope, `heartbeat` `[CONFIRM]`, deferred auth, post-MVP route geometry).
  - **Final Checks**: Simulator `pytest` (`16` passed), `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd run test` (`10` files, `60` passed), and `npm.cmd run build` (restored default `mock` mode) all passed.

### M5 — MVP hardening
- [x] Run acceptance checks (below)
- [x] 30-minute run with no visible slowdown or memory growth
- [x] Works in Chrome and Edge, usable on a phone browser
- [x] Check map tiles on the demo machine's network
- [x] No secrets in the client bundle

## MVP acceptance checks

- [x] Map and bus list appear
- [x] 120 simulated buses all shown, none missing
- [x] Markers move without reloading the map
- [x] Search finds the right bus; selecting shows correct details
- [x] Follow mode only follows when enabled
- [x] Old reading never replaces a newer one; duplicates ignored
- [x] Invalid coordinates rejected safely
- [x] GPS lost -> stale state shown; device silent -> offline shown
- [x] Network loss shows a connection warning; restore reloads the snapshot
- [x] Map failure leaves the list usable (automated `FleetMap` error fallback + unit-tested list/store; live tile-block not simulated in browser)

### B0 — Production Backend Foundation
- [x] Separate `backend/` FastAPI package (`app/main.py`, `app/core/config.py`, `tests/test_app.py`, `Dockerfile`, `.dockerignore`, `requirements.txt`, `requirements-dev.txt`, `README.md`)
- [x] Root `.env.example` and `compose.yaml` (`python:3.13.3-slim`, non-root `appuser`, `127.0.0.1:8000:8000`, dedicated `sjit_fleet_net`, healthcheck)
- [x] `GET /api/health` (reporting `status: "ok"`, UTC `server_time`, `database: "not_configured"`, `mqtt: "not_configured"`) and `/docs` Swagger UI
- [x] `docs/BACKEND-ROADMAP.md` (B0–B9 roadmap, agreed stack, confirmed requirements vs assumptions, unresolved API contract issues)
- [x] Verified `docker compose config`, `docker compose up -d --build` (`sjit-fleet-backend` `healthy`), `http://127.0.0.1:8000/api/health`, `http://127.0.0.1:8000/docs`, `backend` `pytest` (`4` passed), `simulator` `pytest` (`16` passed), and `web` `typecheck`/`lint`/`vitest` (`60` passed)/`build`.

### B1 — PostgreSQL, PostGIS and Database Foundation
- [x] Extended `compose.yaml` with `postgres` (`postgis/postgis:17-3.5`, `postgres_data` volume, internal `sjit_fleet_net` only, `mem_limit: 512m`) and optional `pgadmin` (`dpage/pgadmin4:9.2`, `tools` profile, `127.0.0.1:5050`)
- [x] Added async SQLAlchemy 2.0.40 + Psycopg 3.2.6 + GeoAlchemy2 0.17.1 + Alembic 1.15.2 with bounded pool (`pool_size=5`, `max_overflow=5`, `pool_timeout=10`) and DB-aware `/api/health` (`200` ok / `503` degraded; `mqtt: "not_configured"`)
- [x] Created `buses`, `devices`, `RANGE (fix_time)`-partitioned `telemetry_history` (+ `telemetry_history_default`), and `latest_positions` with PostGIS `GEOGRAPHY(POINT, 4326)` and numeric CHECK constraints
- [x] Initialized Alembic (`0001_initial_fleet_schema`) and idempotent dev seed (`python -m app.db.seed`: 120 buses + 120 devices, 0 telemetry)
- [x] Created `docs/DATABASE-DESIGN.md`, updated `backend/README.md` and `docs/BACKEND-ROADMAP.md`
- [x] Verified migrations (upgrade/downgrade/re-upgrade on disposable `sjit_fleet_test`), restart persistence, `pgadmin` profile + `docker stats`, backend `pytest` (`6` passed), simulator `pytest` (`16` passed), and frontend `typecheck`/`lint`/`vitest` (`60` passed)/`build`.

### B2–B5 — Complete Local Backend Integration
- [x] **B2 (MQTT)**: Added `eclipse-mosquitto:2.0.20` (`allow_anonymous false`, `127.0.0.1:1883`), `paho-mqtt==2.1.0` (`CallbackAPIVersion.VERSION2` + `loop.call_soon_threadsafe`), `sjit/fleet/{bus_id}/telemetry` topic validation, and `simulator/mqtt_publisher.py` (`1/10/30/60/120` buses)
- [x] **B3 (Ingestion)**: Implemented `TelemetryIngestor` (`asyncio.Queue(maxsize=2000)`, Pydantic validation, `buses`/`devices` verification, isolated duplicate rule, out-of-order rejection, `gps_valid=false` coordinate preservation, Core SQL `telemetry_history` insert, atomic `latest_positions` upsert, `make_point_wkt` PostGIS consistency)
- [x] **B4 (REST API)**: Implemented DB-backed `/api/health` (DB + MQTT readiness), `/api/buses`, `/api/buses/{bus_id}`, `/api/positions/latest` (with `schema_version`, no fabrication)
- [x] **B5 (Live WebSocket)**: Implemented `/ws/telemetry` (`WsConnectionManager`, bounded per-client queues `maxsize=256`, committed-only `position` broadcasts, `10s` `heartbeat`, clean disconnect)
- [x] **Integration Acceptance (140s @ 120 buses, 5s interval)**: `3,369` published (`24.06/s`), `3,369` received (`0` queue drops, `0` DB errors), `3,353` accepted & stored in `telemetry_history`, `120` unique buses in `latest_positions`, `9` duplicates + `7` invalid rejected, live React dashboard verified (`ws_clients: 1 -> 2 -> 0`, `0` console/network errors), anonymous MQTT rejected, `503` degraded health on Mosquitto stop, restart persistence verified (`3,353` / `120`), and `docs/BACKEND-INTEGRATION.md` created.
- **MVP Crash-Recovery & Message-Loss Limitations**: MQTT QoS 1 acknowledges broker receipt to Mosquitto before async DB persistence completes; if the backend crashes or its bounded `2000`-item in-memory queue overflows during a DB outage, queued in-flight readings can be lost without a persistent dead-letter/WAL queue.

### B6.1 — Database Retention and Reliability Hardening
- [x] Implemented `app/db/maintenance.py` (`ensure-partitions` with safe `telemetry_history_default` row migration, `prune` with `dry_run=True` default and `--execute` required for drops, `RETENTION_DAYS=60`, `PARTITION_DAYS_AHEAD=7`)
- [x] Migrated existing `3,353` rows from `telemetry_history_default` into `telemetry_history_2026_12_09` and pre-created 9 daily partitions (`2026_12_08`..`2026_12_16`); verified idempotent re-runs
- [x] Verified `EXPLAIN ANALYZE` on `latest_positions` (`0.132 ms`), per-bus `telemetry_history` (`0.437 ms`), and cross-fleet time-range partition pruning (`0.522 ms`)
- [x] Verified binary `pg_dump` (`227K`) and `pg_restore` into disposable `sjit_fleet_restore_test` (`120`, `120`, `3353`, `120` rows)
- [x] Documented `fix_time` vs `received_at` retention evaluation, ingestion reliability findings (Paho manual ack, `clean_session=False`, no Redis), and created `docs/DATABASE-MAINTENANCE.md`.

### B6.2 — Telemetry Reliability and Security Hardening
- [x] **Phase A (Reliable MQTT Ingestion)**: Enabled Paho `manual_ack_set(True)`, `clean_session=False`, persistent `client_id="sjit-fleet-backend-ingest"`, `mosquitto_data` volume, graceful `TelemetryIngestor.stop()` queue drain, DB-commit-before-ack lifecycle (unacked on transient DB errors, acked on commit/terminal rejections), and connection-generation guard (`mqtt_ack_sent` / `mqtt_ack_skipped_stale`).
- [x] **Phase B (Durable Duplicate Detection)**: Added `payload_hash` (`VARCHAR(64)`) to `telemetry_history` and `latest_positions` via Alembic `0002_payload_hash_admin` (verified downgrade/upgrade on `sjit_fleet_test`) while preserving `(device_id, sequence)` contract rule without `UNIQUE(device_id, sequence)`.
- [x] **Phase C (MQTT Security)**: Added `mosquitto/config/acl` (`sjit_ingest` read-only, `sjit_sim` write-only, `pattern write sjit/fleet/%u/telemetry`), verified anonymous/bad-password rejection and cross-device publish blocking.
- [x] **Phase D (Dashboard Admin Auth)**: Added `admin_users` table, Argon2id (`argon2-cffi==23.1.0`), `PyJWT==2.10.1` HttpOnly cookie + Bearer auth with `token_version` logout revocation, `LoginRateLimiter`, `app.db.provision_admin` CLI (no default password), protected REST/WS (`401`/`4401`), and minimal `LoginOverlay` + `Sign out` in live mode (`mock` mode unchanged).
- [x] **Phase E (Local MQTT TLS 8883)**: Configured Mosquitto TLS listener on `127.0.0.1:8883` with Git-ignored local dev CA/server certs (`mosquitto/certs/generate_dev_certs.ps1`), added `--tls`/`--ca-certs` to `simulator/mqtt_publisher.py`, verified valid CA connection and untrusted cert rejection (`SSLCertVerificationError`).
- [x] **Phase F (Verification & Docs)**: Verified `16` backend pytest + `16` simulator pytest + `60` frontend Vitest (`92` total), `typecheck`, `lint`, `build`, persistent session across backend restart, DB outage (`503` degraded + recovery), authenticated 120-bus TLS browser test (`120/120`, `0` console errors, `~100.09 MiB` combined container RAM), restored mock mode, and created `docs/SECURITY-AND-RELIABILITY.md`.

### B7 — Full Backend Stress Testing and Reliability Verification
- [x] **Reliability Audit & Fixes**: Reconciled B6.2 DB-outage redelivery behavior, added `on_db_recovered` -> `MqttTelemetryClient.reconnect()` (fixing Paho `disconnect()` auto-reconnect suppression), added `max_queue_depth` tracking, and added WebSocket `Origin` validation + CSRF `Origin` check on `POST /api/auth/logout`.
- [x] **30-Minute 120-Bus TLS Endurance Test**: `43,200` generated (`24.00/s`), `43,200` PUBACKs, `43,200` received, `43,200` DB committed (`+43,200` rows in `telemetry_history`, `120` in `latest_positions`), `43,200` MQTT ACKs, `43,200` WS `position` frames (+`181` heartbeats), `0` drops/errors, `max_queue_depth=19`, `+14.38 MiB` DB growth, `~138.34 MiB` combined container RAM.
- [x] **Fault Recovery & Scale Benchmarks**: Verified `SIGKILL` backend restart, Mosquitto restart persistence, PostgreSQL outage (`503` + recovery), duplicate/OOO/invalid-GPS, 120-bus burst (`120/120`), isolated queue saturation (`10` dropped + recovery), 3 concurrent WS clients (`5/5` each), and disposable `sjit_fleet_bench` (`100k` @ `1.24s` / `49.08 MiB`, `1M` @ `14.95s` / `337.16 MiB`, `latest=0.034ms`, `bus_1d=2.795ms`, `range_1h=7.295ms`).
- [x] **Security, Browser & Docs**: Verified all security controls, authenticated 120-bus browser workflow (login, live movement, search `BUS_042`, alerts, multi-tab cookie reuse, sign-out), restored mock mode, and created `docs/BACKEND-BENCHMARK.md`.

### B8 — Production Deployment Preparation and Final Software Acceptance
- [x] **Production Compose & Nginx HTTPS/WSS**: Created `compose.prod.yaml`, multi-stage `nginx/Dockerfile` (`VITE_DATA_SOURCE=live`, `VITE_API_BASE_URL=""` same-origin), `nginx/nginx.conf` + `nginx/security_headers.conf` (TLS 1.2/1.3, HSTS, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `/api/` & `/ws/telemetry` proxy), and `mosquitto/config/mosquitto_prod.conf` (TLS `8883` only, plaintext `1883` disabled).
- [x] **Production Security & WS Revocation**: Added fail-fast `Settings` validation for `ENVIRONMENT=production` (requires explicit `JWT_SECRET_KEY`, `AUTH_COOKIE_SECURE=true`, no dev passwords, no `*` origin), active WebSocket disconnection on `POST /api/auth/logout` (`4401`) and token expiry (`disconnect_expired`), and verified `npm audit --omit=dev` (`0` vulnerabilities).
- [x] **Automated Maintenance & Monitoring**: Created `ops/db_maintenance.{ps1,sh}`, `ops/backup_db.{ps1,sh}`, and `ops/check_status.{ps1,sh}`; verified `ensure-partitions`, `prune` dry-run, binary `pg_dump` (`74.2 KB`), and disposable `pg_restore` (`120` buses, `1` admin).
- [x] **Local Acceptance & Docs**: Verified `127.0.0.1:1883` closed, `Secure; HttpOnly; SameSite=lax` cookie, `WSS` telemetry & `4401` logout revocation, `120` buses across container restarts (`~213.78 MiB` combined RAM), and created `DEPLOYMENT-GUIDE.md`, `PRODUCTION-CHECKLIST.md`, `OPERATIONS-GUIDE.md`, `FINAL-SYSTEM-REPORT.md`. (Note: built-in webview browser rejected untrusted local dev CA with `net::ERR_CERT_AUTHORITY_INVALID`.)


### M6.7 — Physical LTE firmware integration

- 2026-12-11, context and specification. Confirmed the clean `feat/physical-lte-integration` baseline `0cec123` and backup branch. Reviewed the hardware-team diff and retained the v1 identity, five-second cadence, QoS 1 and Compose ingestion path.
- Implementation. Integrated the modular modem, MQTT, identity and LCD firmware. Restored durable EEPROM reservations, GPS-loss heartbeats and correlated USB acknowledgements. Separated MQTT and cellular UART ownership and fixed monitor scheduling and interrupted-publish completion. Added optional per-bus password hashes and same-epoch replay rejection without a schema migration.
- Software verification. Eight UNO builds fit, including the CA provisioning configuration. C++ EEPROM/UART fixtures, PostgreSQL backend (20), Python bridge (7), simulator (16), web (61), mobile (4), both Compose validations and isolated MQTT TLS/ACL verification passed. Web typecheck, lint and build and mobile typecheck and lint passed.
- Physical handoff pending. Qualify the real modem firmware, SIM, TLS hostname/date behavior, EEPROM and watchdog recovery, stack high-water, and confirm simultaneous authenticated web/mobile display of the same committed GPS readings. See the [M6.7 runbook](hardware/PHYSICAL-LTE-INTEGRATION.md).


### M7 — Software completion and hardware-ready release

- Context. Physical GNSS, LTE and hardware acceptance are deferred. The laptop-hosted Docker Compose stack remains authoritative. M6.7 firmware and the live BUS_121 / DEV_121 enrollment were preserved.
- Implementation. Fleet membership is derived independently of position data on web and mobile. The clients retain REST metadata and position recovery while the socket is unavailable, bound access-denial retries, and preserve the latest contact time across same-fix replays. Mobile follow updates use the selected bus coordinates. The localhost origin defaults, PowerShell lifecycle scripts and Android loopback network policy are recorded in the [laptop release guide](M7-LAPTOP-RELEASE.md).
- Verification. Backend 20, web 64, mobile 10, bridge 7 and simulator 16 tests passed. The isolated 30/120-bus live checks committed 48/180 packets. The signed standalone APK launched on the x86_64 emulator. Authenticated Android fleet validation and physical GPS, LTE, hardware and wireless acceptance remain pending.

## Decisions log

| Decision | Choice | Reason |
|---|---|---|
| Web language/framework | TypeScript + React + Vite | Typed shared contract, large ecosystem, fast dev |
| Styling | Tailwind + shadcn/ui | Fast, consistent, owned code |
| Map | MapLibre + OpenFreeMap (OSM) | No key, no cost, GPU rendering for many markers |
| State / validation | Zustand / Zod | Small, simple, safe against bad data |
| Live data | REST snapshot + WebSocket | Starting picture + pushed updates |
| Mobile | PWA student view first; native app (React Native likely) later | One language across web and mobile, undecided until web is stable |
| Hosting | College server (target); local machine as demo fallback | Subject to IT approval |

## Open questions

- Final telemetry contract sign-off (backend + embedded teams)
- Public endpoint / ports available on the college server?
- Real bus IDs and route list
- Auth approach for the dashboard
- Which A7672S variant and whether GNSS comes from the module or the separate receiver

## Notes / issues found

- 2026-12-08 (M0): `API-CONTRACT.md` and `PROGRESS.md` are located in the workspace root (`d:\SMF\`) rather than `docs/`. No `.git` repository is initialized yet.
- 2026-12-08 (M0): `create-vite` v9.4.0 defaulted to TypeScript `~7.0.2` and `oxlint`; TypeScript was pinned to `^5.9.3` for `typescript-eslint` compatibility and ESLint was configured explicitly.
