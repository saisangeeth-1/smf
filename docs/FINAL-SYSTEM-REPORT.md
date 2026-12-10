# SJIT Smart Fleet Management — Final Software Acceptance Report (B8)

## 1. Executive Summary
The SJIT Smart Fleet Management software platform (Frontend MVP M0–M5 + Production Backend B0–B8) is complete and verified for local production-style deployment via Docker Compose, Nginx HTTPS/WSS reverse proxy, Eclipse Mosquitto MQTT over TLS (`8883`), FastAPI + async Psycopg 3 ingestion, and PostgreSQL 17 + PostGIS 3.5.

---

## 2. Architecture
- **Edge / Telemetry**: Devices publish QoS 1 JSON over MQTT TLS `8883` (`sjit/fleet/{bus_id}/telemetry`) enforced by per-device Mosquitto ACLs (`pattern write sjit/fleet/%u/telemetry`).
- **Backend**: Single-worker Uvicorn (`--proxy-headers`), `MqttTelemetryClient` (`clean_session=False`, `manual_ack_set(True)`, generation guard), `TelemetryIngestor` (bounded `2000`-item queue, DB-commit-before-ACK, `on_db_recovered` reconnect), `WsConnectionManager` (active logout/expiry revocation).
- **Database**: PostgreSQL 17.5 + PostGIS 3.5 (`buses`, `devices`, daily-partitioned `telemetry_history`, `latest_positions`, `admin_users`), automated partition creation & 60-day dry-run-safe retention.
- **Frontend / Proxy**: Multi-stage Node 22 + Nginx 1.27 Alpine serving React SPA on same-origin HTTPS (`443` / `8443`), proxying `/api/` and `/ws/telemetry` (`WSS`) with TLS 1.2/1.3 and security headers.

---

## 3. Verified Benchmark & Acceptance Metrics
- **30-Minute Endurance (B7, 120 buses @ 5s over MQTT TLS 8883)**: `43,200` generated (`24.00/s`), `43,200` PUBACKs, `43,200` DB committed, `43,200` MQTT ACKs, `43,200` WS `position` frames (+ `181` heartbeats), `0` drops/errors, `max_queue_depth=19`, `+14.38 MiB` DB growth, `~138.34 MiB` combined container RAM.
- **Disposable DB Scale (B7)**: `100,000` rows (`1.24s`, `49.08 MiB`, `latest=0.047ms`, `bus_1d=0.010ms`, `range_1h=0.004ms`); `1,000,000` rows (`14.95s`, `337.16 MiB`, `latest=0.034ms`, `bus_1d=2.795ms`, `range_1h=7.295ms`).
- **Production-Style Stack (B8, `compose.prod.yaml`)**: `~213.78 MiB` combined RAM across 4 healthy containers (`nginx` `11.23 MiB`, `backend` `84.65 MiB`, `postgres` `114.6 MiB`, `mosquitto` `3.30 MiB`); `120` buses persisted across container restarts; `Secure; HttpOnly; SameSite=lax` cookies; active `WSS` revocation (`4401`) on logout.

---

## 4. Known Limitations & Hardware Prerequisites (B9)
- **Browser CA trust**: Local dev HTTPS CA (`nginx/certs/ca.crt`) is not in the OS trust store; college server deployment requires a CA-signed or Let's Encrypt certificate.
- **Scale caveat**: 1M-row benchmark does not prove 20.736M-row production performance.
- **Contract sign-off**: MCU reboot `sequence` reuse disambiguation (`payload_hash` + `fix_time`) awaits embedded-team approval.
- **Hardware (B9)**: Physical STM32 + SIMCom A7672S MQTT TLS cipher/CA compatibility and real college bus/route metadata remain pending B9.
