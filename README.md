# SJIT Smart Fleet Management System

Real-time college bus fleet monitoring dashboard and telemetry backend for **St. Joseph's Institute of Technology (SJIT)** — designed for **120 buses** reporting GPS telemetry every **5 seconds** (~**24 readings/sec**) with **60-day historical retention**.

[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![MapLibre GL JS](https://img.shields.io/badge/MapLibre_GL_JS-6-396CB2)](https://maplibre.org/)
[![Python](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL_17_+_PostGIS_3.5-4169E1?logo=postgresql&logoColor=white)](https://postgis.net/)
[![Eclipse Mosquitto](https://img.shields.io/badge/Mosquitto-2.0.20-3C5280?logo=eclipsemosquitto&logoColor=white)](https://mosquitto.org/)
[![Docker Compose](https://img.shields.io/badge/Docker_Compose-2496ED?logo=docker&logoColor=white)](https://docs.docker.com/compose/)

---

## Dashboard Screenshots

### Desktop Light Mode (120 Buses)
![SJIT Smart Fleet Dashboard - Light Mode](docs/screenshots/dashboard-light.png)

### Desktop Dark Mode (120 Buses)
![SJIT Smart Fleet Dashboard - Dark Mode](docs/screenshots/dashboard-dark.png)

---

## Scope & Current Status

- **Implemented & Verified Software (M0–M5, B0–B8, Frontend Motion Refinement)**:
  - React + TypeScript + MapLibre GL JS live fleet dashboard (`mock` and `live` modes).
  - Motion & animation system (`motion` for React 19, coordinated entrance choreography, `RollingDigits` odometer KPIs, `layoutId` shared transitions, mobile rubber-band/fling details sheet, `prefers-reduced-motion`).
  - FastAPI + async Psycopg 3 + SQLAlchemy 2.0 + Alembic backend with PostgreSQL 17 / PostGIS 3.5 daily partitioning (`telemetry_history`) and `latest_positions`.
  - Eclipse Mosquitto 2.0.20 MQTT broker (TLS `8883`, topic ACLs, persistent sessions, manual DB-commit-before-ACK).
  - Nginx 1.27 Alpine multi-stage HTTPS/WSS reverse proxy and Argon2id + HttpOnly JWT administrator authentication.
  - Standalone Python FastAPI + MQTT simulator (`simulator/`).
- **Pending (Not Yet Executed — B9+)**:
  - **Physical hardware integration**: STM32 + GNSS + SIMCom A7672S cellular module TLS cipher/CA verification and embedded-team sign-off on MCU reboot `sequence` reuse.
  - **College server deployment**: Deploying `compose.prod.yaml` onto the institutional Ubuntu server with CA-signed/Let's Encrypt TLS certificates and real fleet bus/device metadata.
  - **Student / staff mobile application**: Out of current MVP scope.

---

## System Architecture

```mermaid
flowchart LR
  DEV["Simulated / Planned STM32 + A7672S Devices"] -->|"MQTT QoS 1 over TLS (8883)"| MQTT["Eclipse Mosquitto 2.0.20 (ACLs + Persistence)"]
  MQTT -->|"Paho MQTT (manual_ack_set + clean_session=False)"| ING["FastAPI TelemetryIngestor (Bounded Queue + Validation)"]
  ING -->|"Async SQLAlchemy / Psycopg 3"| PG["PostgreSQL 17 + PostGIS 3.5 (Daily Partitions + latest_positions)"]
  ING -->|"Committed-only fanout"| WS["WsConnectionManager (/ws/telemetry)"]
  SPA["React 19 + MapLibre SPA"] <-->|"Same-Origin HTTPS / WSS"| NGINX["Nginx 1.27 Reverse Proxy (TLS 1.2/1.3 + Security Headers)"]
  NGINX <-->|"HTTP / WS (Internal Network)"| API["FastAPI REST + WebSocket (Uvicorn)"]
  WS --> API
```

---

## Technology Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 19, TypeScript (strict), Vite 8, Tailwind CSS 4, Lucide React, Motion (`motion/react`), Zustand, Zod |
| **Mapping** | MapLibre GL JS 6, OpenFreeMap (`liberty` & `dark` styles, no API key), custom 15 fps `markerSmoother` |
| **Backend** | Python 3.13, FastAPI 0.115, Uvicorn (1 worker), Pydantic Settings, SQLAlchemy 2.0 (async), Psycopg 3, Alembic, GeoAlchemy2 |
| **Database** | PostgreSQL 17.5 + PostGIS 3.5 (range-partitioned `telemetry_history` by `fix_time`, `latest_positions`, `buses`, `devices`, `admin_users`) |
| **Messaging** | Eclipse Mosquitto 2.0.20, Paho MQTT 2.1.0 (QoS 1, manual ACK, topic ACLs, TLS 8883) |
| **Security** | Argon2id (`argon2-cffi`), PyJWT (`HS256` HttpOnly `SameSite=Lax` cookie), sliding-window login rate limiter, WebSocket/CSRF `Origin` validation |
| **Deployment** | Docker Compose (`compose.yaml` dev, `compose.prod.yaml` prod), Nginx 1.27 Alpine multi-stage SPA + TLS proxy, `ops/` maintenance scripts |
| **Testing** | Vitest (frontend), Pytest (backend + simulator) |

---

## Implemented Features

- **Live Fleet Map & 120-Bus Performance**: Single MapLibre instance with GeoJSON source updates, zoom-interpolated directional markers, `symbol-sort-key` selection prominence, route polylines, selected-bus trail, fit-all, follow mode (auto-cancels on manual pan/zoom), and light/dark OpenFreeMap styles.
- **Fleet Monitoring & Filtering**: Symmetric `Total Fleet` + `2x2` status filter cards (`Moving`, `Stopped`, `Stale GPS`, `Offline`) with `RollingDigits` odometer animations, search by bus ID/route/registration, and consistent `x.x km/h` speed formatting.
- **Coordinated Motion & Interaction System**: 800–1200 ms non-blocking entrance choreography, `layoutId` shared-element selection/filter rings, origin-aware spring popovers (`AlertsBell`, `DemoControlsPopover`), initial loading skeletons, `prefers-reduced-motion` support, and a draggable rubber-band/fling mobile bottom sheet.
- **Telemetry Correctness & Reliability**: Dual-clock status rules (`received_at` > 60s = `offline`; `fix_time` > 15s or `gps_valid=false` = `stale`), `gps_valid=false` last-known coordinate preservation, duplicate & out-of-order rejection, DB-commit-before-ACK lifecycle, and `on_db_recovered` MQTT reconnect redelivery.

---

## Repository Structure

```text
SMF/
├── AGENTS.md                 # Fixed project rules, status thresholds & design conventions
├── compose.yaml              # Local development Docker Compose (Postgres, Mosquitto, Backend, optional pgAdmin)
├── compose.prod.yaml         # Production-style Compose (Nginx HTTPS/WSS, TLS-only Mosquitto, internal Postgres/Backend)
├── .env.example              # Development environment template
├── .env.prod.example         # Production environment template (safe placeholders only)
├── web/                      # React + Vite + TypeScript frontend
│   ├── src/
│   │   ├── components/       # Header, Sidebar, AlertsBell, AlertToasts, DemoControlsPopover, LoginOverlay
│   │   ├── features/         # fleet/ (SummaryCards, BusList, statusMeta), tracking/ (BusDetailsPanel)
│   │   ├── maps/             # FleetMap, MapLegend, busGeoJson, markerSmoother, mapConfig
│   │   ├── motion/           # variants.ts, RollingDigits.tsx
│   │   ├── services/         # FleetDataSource, mock, live, restClient, wsClient, authClient
│   │   ├── stores/           # fleetStore.ts (Zustand)
│   │   ├── types/            # telemetry.ts (Zod schemas)
│   │   └── utils/            # status.ts, format.ts, alerts.ts
│   └── tests/                # 61 Vitest unit tests
├── backend/                  # FastAPI + SQLAlchemy + Alembic + Paho MQTT production backend
│   ├── app/                  # api/, core/ (config, security), db/ (models, seed, maintenance, provision_admin), services/
│   ├── alembic/              # Migrations 0001 (PostGIS + partitioned telemetry_history) & 0002 (payload_hash + admin_users)
│   └── tests/                # 18 Pytest integration & security tests
├── simulator/                # Standalone FastAPI + MQTT telemetry simulator (1/10/30/60/120 buses)
├── mosquitto/                # Mosquitto configs (mosquitto.conf, mosquitto_prod.conf, acl) & local dev cert script
├── nginx/                    # Multi-stage SPA + HTTPS/WSS reverse proxy Dockerfile, nginx.conf, security_headers.conf
├── ops/                      # PowerShell & Bash backup (pg_dump), partition/retention maintenance, and status scripts
└── docs/                     # API-CONTRACT, DATABASE-DESIGN, BACKEND-BENCHMARK, DEPLOYMENT-GUIDE, ux/REFINEMENT-PLAN, etc.
```

---

## Prerequisites & Windows Setup

- **Node.js** `20+` (verified on `26.14.0`) and **npm**
- **Python** `3.13+` (for local simulator)
- **Docker Desktop** with WSL 2 Linux containers (for backend/Mosquitto/PostgreSQL/Nginx)
- **Windows PowerShell 5.1**

---

## Running the Frontend

### 1. Mock Mode (Default — No Backend Required)
```powershell
cd D:\SMF\web
npm.cmd install
npm.cmd run dev
```
Open `http://localhost:5173/`. Use the header **Mock feed** pill to switch fleet size (`10`/`30`/`60`/`120` buses), playback speed (`1x`/`2x`/`5x`), and fault injection.

### 2. Live Mode (Connected to Local Backend or Production Stack)
Create `web/.env.local` (git-ignored) with:
```env
VITE_DATA_SOURCE=live
VITE_API_BASE_URL=http://127.0.0.1:8000
```
Then run `npm.cmd run dev` (or `npm.cmd run build` + `npx.cmd vite preview --port 4173`). Remove `web/.env.local` to restore default mock mode. *(Note: `nginx/Dockerfile` builds `web/` with `VITE_DATA_SOURCE=live` and `VITE_API_BASE_URL=""` for same-origin HTTPS/WSS hosting.)*

---

## Docker Compose Deployment

### Development Stack (`compose.yaml`)
```powershell
.\mosquitto\certs\generate_dev_certs.ps1
docker compose up -d --build
docker compose exec -T backend alembic upgrade head
docker compose exec -T backend python -m app.db.seed --count 120
docker compose exec backend python -m app.db.provision_admin --username sjit_admin
```
Stream 120 simulated buses over MQTT TLS (`127.0.0.1:8883`):
```powershell
.\simulator\.venv\Scripts\python.exe simulator\mqtt_publisher.py --buses 120 --tls --ca-certs mosquitto\certs\ca.crt --port 8883
```

### Production-Style Stack (`compose.prod.yaml`)
Copy `.env.prod.example` to `.env.prod`, replace all `CHANGE_ME_*` secrets, generate local or CA-signed HTTPS/MQTT certs, and start:
```powershell
.\mosquitto\certs\generate_dev_certs.ps1
.\nginx\certs\generate_dev_https_certs.ps1
docker compose -f compose.prod.yaml --env-file .env.prod up -d --build
docker compose -f compose.prod.yaml --env-file .env.prod exec -T backend alembic upgrade head
docker compose -f compose.prod.yaml --env-file .env.prod exec backend python -m app.db.provision_admin --username sjit_admin
```
See [docs/DEPLOYMENT-GUIDE.md](docs/DEPLOYMENT-GUIDE.md) and [docs/OPERATIONS-GUIDE.md](docs/OPERATIONS-GUIDE.md) for Ubuntu server commands, automated `pg_dump` backups, and daily partition/60-day retention scheduling.

---

## MQTT Telemetry Flow & API Overview

- **MQTT Topic**: `sjit/fleet/{bus_id}/telemetry` (QoS 1, payload validated by Pydantic against `docs/API-CONTRACT.md`, server adds UTC `received_at`, topic `bus_id` must match payload `bus_id`).
- **REST Endpoints**:
  - `GET /api/health` *(public)* — DB & MQTT readiness (`200` ok / `503` degraded), ingest counters, `ws_clients`, queue depth.
  - `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
  - `GET /api/buses`, `GET /api/buses/{bus_id}`, `GET /api/positions/latest` *(authenticated)*
- **WebSocket**: `WS /ws/telemetry` (or `WSS` via Nginx) — sends `position` and `10s` `heartbeat` frames.

---

## Authentication & Security Architecture

- **Dashboard Auth**: Explicit admin provisioning via `python -m app.db.provision_admin` (no public registration, no default passwords), **Argon2id** password hashing, **HS256 JWT** stored in `HttpOnly; SameSite=Lax` cookie (`Secure` required in production), sliding-window login rate limiting, `Origin` validation on WebSocket/logout, and active WebSocket termination (`4401`) on logout or token expiry.
- **MQTT Security**: Anonymous access disabled (`allow_anonymous false`), Mosquitto ACLs (`sjit_ingest` read-only, `sjit_sim` write-only, per-device `pattern write sjit/fleet/%u/telemetry`), TLS `8883` only in `compose.prod.yaml` (plaintext `1883` disabled).
- **Network Isolation**: PostgreSQL (`5432`) and FastAPI (`8000`) are internal-only in `compose.prod.yaml`; `ENVIRONMENT=production` fails fast if `JWT_SECRET_KEY`, `AUTH_COOKIE_SECURE=true`, or non-default passwords are missing.

---

## Verified Performance & Automated Tests

- **30-Minute Endurance Test (`B7`, 120 buses @ 5s over MQTT TLS 8883)**:
  - `43,200` generated (`24.00 readings/sec`), `43,200` PUBACKs, `43,200` committed DB records, `43,200` MQTT ACKs, `43,200` WebSocket `position` frames (`+181` heartbeats), `0` drops/errors, `max_queue_depth=19`, `+14.38 MiB` DB growth, `~138.34 MiB` combined container RAM.
- **Disposable DB Scale Benchmark (`B7`, `sjit_fleet_bench`)**:
  - `100,000` rows: `1.24s` insert (`80,519/s`), `49.08 MiB`, `latest_positions=0.047 ms`, `bus_1d=0.010 ms`, `range_1h=0.004 ms`.
  - `1,000,000` rows: `14.95s` insert (`60,192/s`), `337.16 MiB`, `latest_positions=0.034 ms`, `bus_1d=2.795 ms`, `range_1h=7.295 ms`.
- **Automated Test Suites**:
  - **Frontend (`web/`)**: `61` Vitest tests passing (`typecheck`, `lint`, `build` clean)
  - **Backend (`backend/`)**: `18` Pytest tests passing
  - **Simulator (`simulator/`)**: `16` Pytest tests passing
  - **Total**: **95 passing automated tests**

---

## UI Checkpoints & Rollback

Pre-motion UI baseline preserved locally on branch `feat/frontend-ux-refinement`:
- **Checkpoint commit**: `ab03d913015f9fd9a17c0521c0c5f72fbaa4b54d` (`ab03d91`)
- **Backup branch**: `backup/ui-before-motion`
- **Tag**: `v1.0.0-ui-baseline`

```powershell
git checkout feat/frontend-ux-refinement
git reset --hard v1.0.0-ui-baseline
```

---

## Current Limitations & Future Roadmap

- **MCU reboot sequence ambiguity**: `API-CONTRACT.md` currently rejects `(device_id, sequence)` duplicates; `payload_hash` is persisted so `(fix_time, payload_hash)` reboot disambiguation can be enabled after embedded-team sign-off.
- **At-least-once QoS 1 delivery**: A crash between DB commit and MQTT `ack()` causes QoS 1 redelivery (handled idempotently by duplicate rejection).
- **Scale caveat**: 1M-row benchmark results in a disposable DB do not prove 20.736M-row production performance.
- **Next milestone (B9)**: College Ubuntu server deployment with CA-signed TLS certificates, real bus/device import, and physical STM32 + SIMCom A7672S hardware integration.

---

## Acknowledgment

Developed as an engineering internship project for **St. Joseph's Institute of Technology (SJIT)** — Transport Fleet Monitoring MVP & Production Backend Preparation.
