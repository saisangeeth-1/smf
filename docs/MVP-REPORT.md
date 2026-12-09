# SJIT Smart Fleet Management — MVP Report (M5)

## 1. Implemented Features

- **Map-First Live Dashboard**: Collapsible navigation sidebar (`Live Tracking`, `Alerts`, `Map settings`, live/mock feed status), header (`SJIT Smart Fleet Management` / `St. Joseph's Institute of Technology`, feed indicator, Light/Dark toggle, alerts bell, `Transport Admin` badge).
- **Fleet Monitoring Panel**: 5 clickable summary filter cards (`Total`, `Moving`, `Stopped`, `Stale GPS`, `Offline`), search by bus ID / route / available registration, filtered bus count, and scrollable bus list with status indicators, route badges, speeds, and relative contact age.
- **MapLibre GL JS Live Map**: Single persistent `Map` instance with OpenFreeMap (`liberty` / `dark` styles), GeoJSON-backed directional bus markers with 15 fps visual smoothing, selected-bus halo, zoom-aware labels, planned route lines (mock mode), 30-point selected bus trail, `Fit all`, `Hide/Show routes`, `MapLegend`, and expanded-map toggle.
- **Selected Vehicle Details Card**: Floating bottom-right desktop card (compact bottom panel on mobile) displaying speed, heading, GPS/device health pills, fix/contact timestamps, coordinates, sequence number, `Follow bus`, and `Copy location`.
- **Telemetry Correctness & Alerts**: Zod schema validation, duplicate (`device_id + sequence`) and out-of-order (`fix_time`) rejection, `gps_valid: false` position preservation, `server_time` clock-offset compensation, transition-based alerts with 60s cooldown, and auto-dismissing toast notifications.
- **Swappable Data Sources**: `FleetDataSource` interface supporting `MockFleetDataSource` (with runtime demo controls) and `LiveFleetDataSource` (REST snapshot + WebSocket `/ws/telemetry` with exponential backoff, bounded snapshot-recovery buffering, 30s feed inactivity watchdog, and `pagehide`/`pageshow` bfcache lifecycle cleanup).
- **Standalone Integration Simulator (`simulator/`)**: Isolated FastAPI + Uvicorn test server simulating 1–120 buses at 5s intervals (~24 readings/s), documented REST/WS endpoints, and configurable fault injection (`/sim/*`). *Not a production backend.*

---

## 2. Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript (strict), Vite 8, Tailwind CSS v4, Lucide React |
| State & Validation | Zustand 5, Zod 4 |
| Mapping | MapLibre GL JS 6, OpenFreeMap (`liberty` & `dark` styles, no API key) |
| Frontend Testing | Vitest 4, ESLint 9, `tsc -b` |
| Integration Simulator | Python 3.13, FastAPI, Uvicorn, Pydantic v2, `pytest`, `httpx` |

---

## 3. System Architecture

```text
[Simulator / Backend]
  ├── GET  /api/health
  ├── GET  /api/buses
  ├── GET  /api/positions/latest
  └── WS   /ws/telemetry (position + 10s heartbeat)
          │
          ▼
[LiveFleetDataSource]  <──(swappable via VITE_DATA_SOURCE)──>  [MockFleetDataSource]
  ├── restClient.ts (AbortController, Zod)
  └── wsClient.ts   (backoff 1s..30s, snapshot recovery, 30s watchdog, bfcache)
          │
          ▼
[fleetStore.ts + ingestRules.ts] ──> [React UI + FleetMap (GeoJSON + MarkerSmoother)]
```

---

## 4. Measured Performance

- **10-Minute Soak (`600.04 s`, 120 buses, 5s interval)**:
  - Emitted / accepted: `14,452` (`0` rejected), WS delivered: `14,401` positions (**`24.000/s`**) + `60` heartbeats.
  - Uvicorn CPU: `1.2%` avg (`7.219 s` CPU time); Private Memory: `39.10 MB -> 39.21 MB` (`+0.11 MB`).
- **30-Minute Endurance (`1800.03 s`, 120 buses, 5s interval)**:
  - Emitted / accepted: `43,248` (`0` rejected), WS delivered: `43,247` positions (**`24.026/s`**) + `180` heartbeats.
  - Fleet availability: `120 / 120` buses at start and end.
  - Uvicorn CPU: `0.99%` avg (`17.843 s` CPU time); Private Memory: `37.84 MB -> 37.62 MB (15m) -> 37.84 MB (30m)` (`0.00 MB` net growth).
- **Measured Browser Recovery Times (`http://localhost:4173/` -> `http://127.0.0.1:8089`)**:
  - Forced WS drop recovery: `1.61 s`
  - Snapshot `503` recovery after clear: `3.58 s`
  - Slow 1.5s snapshot + WS drop recovery: `2.56 s`

---

## 5. Automated Test Results

- **Frontend (`vitest run`)**: **60 tests passing** across 10 test files (`status`, `alerts`, `telemetry`, `ingestRules`, `trail`, `mockControls`, `restClient`, `wsClient`, `liveDataSource`, `smoke`).
- **Simulator (`pytest`)**: **16 tests passing** across `test_simulator.py` and `test_stress_and_faults.py`.
- **Static checks**: `tsc -b` (`typecheck`), `eslint .` (`lint`), and `vite build` all pass with 0 errors.

---

## 6. Known Limitations & Outstanding API Contract Issues

1. **Sequence reuse after MCU reboot**: `API-CONTRACT.md` section 2 states `Duplicate (device_id + sequence) -> ignore`. Reusing the exact same `sequence` (e.g., `1 -> 1`) with a strictly newer `fix_time` is rejected as `duplicate` by both `evaluateIngest` and `FleetSimulator.ingest_reading` until backend/embedded sign-off confirms whether `fix_time` should also be compared.
2. **Missing `schema_version` in API examples**: `GET /api/positions/latest` example in `API-CONTRACT.md` omits `schema_version`, while Section 1 marks it required (`telemetryReadingSchema` requires it).
3. **Bus metadata response format**: `GET /api/buses` returns a bare JSON array (`BusMetadata[]`) matching `restClient.ts`; envelope vs array needs backend confirmation.
4. **Heartbeat confirmation**: `/ws/telemetry` and `heartbeat` frames remain `[CONFIRM]` in `API-CONTRACT.md`; the 30s feed watchdog raises a warning without disconnecting if heartbeats are absent.
5. **Production authentication**: No login/token auth is implemented for MVP (`API-CONTRACT.md` section 4 defers auth to a later milestone).
6. **Real route geometry availability**: `GET /api/routes/:id` is post-MVP; `LiveFleetDataSource.getRoutes()` returns `[]`, so live mode renders buses without planned route polylines.

---

## 7. Remaining Production Backend & Hardware Integration Tasks

- Confirm and freeze `API-CONTRACT.md` items marked `[CONFIRM]` with backend and STM32/A7672S embedded teams.
- Implement production backend service (MQTT/HTTPS ingestion, PostgreSQL/TimescaleDB persistence, `/api/*` + `/ws/telemetry`, authentication).
- Configure real SJIT bus IDs, registrations, and stored route GeoJSON polylines.
- Field-test STM32 + GNSS + A7672S hardware units on campus routes.
