# Security and Reliability Architecture (B6.2)

This document describes the telemetry reliability, duplicate detection, MQTT ACL/TLS security, and dashboard administrator authentication implemented in **B6.2** for SJIT Smart Fleet Management.

---

## 1. MQTT Delivery Guarantees & Acknowledgement Lifecycle

- **Delivery semantics**: **At-least-once** from broker to backend subscriber (`QoS 1`), **NOT end-to-end exactly-once**.
- **Publisher-to-broker vs. broker-to-subscriber**:
  - Hardware/simulator publishers receive a `PUBACK` from Mosquitto upon broker receipt (`QoS 1`).
  - The backend subscriber (`MqttTelemetryClient`, `client_id="sjit-fleet-backend-ingest"`, `clean_session=False`, `manual_ack_set(True)`) does **not** auto-acknowledge messages on arrival.
- **Database acknowledgement lifecycle (`TelemetryIngestor`)**:
  1. `MqttTelemetryClient._handle_message` attaches `(mid, qos, generation)` and queues `RawMqttEnvelope` into the bounded `asyncio.Queue(maxsize=2000)` via `loop.call_soon_threadsafe`.
  2. **Valid telemetry**: After the PostgreSQL transaction (`telemetry_history` insert + `latest_positions` upsert) commits, `ack_callback(mid, qos, generation)` calls `client.ack(mid, qos)` before broadcasting to WebSocket clients.
  3. **Terminal rejections** (malformed JSON, Pydantic schema error, topic/payload `bus_id` mismatch, unregistered bus/device, duplicate, or out-of-order): Acknowledged immediately so permanently invalid packets cannot cause infinite redelivery loops.
  4. **Transient database failure**: Exceptions during DB acquisition/commit are **not** acknowledged; `db_errors` increments and Mosquitto retains the unacknowledged QoS 1 packet. Once a subsequent DB write succeeds, `on_db_recovered` invokes `MqttTelemetryClient.reconnect()` (`client.reconnect()`) so Mosquitto immediately redelivers pending unacked QoS 1 packets.
  5. **WebSocket & Logout Origin validation**: `authenticate_websocket` and `POST /api/auth/logout` validate any present `Origin` header against `ALLOWED_ORIGINS` to prevent Cross-Site WebSocket Hijacking (CSWSH) and cross-origin CSRF.
  5. **Stale generation guard**: `MqttTelemetryClient._generation` increments on every `on_connect`. `ack_message` skips `ack()` if disconnected or if `envelope.generation != self._generation`, preventing acknowledging a packet ID from a previous MQTT session.
  6. **Graceful shutdown**: `MqttTelemetryClient.stop()` disconnects cleanly after `TelemetryIngestor.stop()` drains pending queued messages (up to `3.0s` timeout).
  7. **Mosquitto persistence**: `persistence true` stored in named Docker volume `mosquitto_data` (`/mosquitto/data/`).

---

## 2. Duplicate Detection Strategy

- **Preserved contract rule**: `is_exact_duplicate()` enforces `(device_id, sequence)` equality per `docs/API-CONTRACT.md` Section 2. No `UNIQUE(device_id, sequence)` constraint was added to `telemetry_history` so future MCU reboot handling is not blocked.
- **Durable `payload_hash`**: Migration `0002_payload_hash_admin` adds `payload_hash VARCHAR(64)` (SHA-256 of canonical telemetry fields) to `telemetry_history` and `latest_positions`.
- **Unresolved MCU reboot ambiguity**: If an embedded MCU reboots and reuses the exact previous `sequence` with a newer `fix_time`, current contract semantics still treat it as a duplicate until embedded-team sign-off approves disambiguating by `(fix_time, payload_hash)`.

---

## 3. MQTT Security (Authentication & Topic ACLs)

- Anonymous access is disabled (`allow_anonymous false`).
- Topic ACL file: `mosquitto/config/acl`:
  - `sjit_ingest` (backend subscriber): `topic read sjit/fleet/+/telemetry` and `topic read $SYS/broker/version` (cannot publish).
  - `sjit_sim` (development simulator): `topic write sjit/fleet/+/telemetry` (cannot subscribe).
  - Per-device hardware accounts: `pattern write sjit/fleet/%u/telemetry` (a device authenticated as `BUS_001` can only publish to `sjit/fleet/BUS_001/telemetry`; cross-bus publishes are dropped by Mosquitto).
- Plaintext listener `1883` is bound to `127.0.0.1` only for local/internal Docker development.

---

## 4. Dashboard Administrator Authentication

- **No public registration**, **no default password**, **no student/staff roles**.
- **Password hashing**: Argon2id via `argon2-cffi==23.1.0`.
- **Provisioning CLI**:
  ```powershell
  docker compose exec backend python -m app.db.provision_admin --username <admin_user>
  ```
  (Prompts interactively via `getpass` when `--password` is omitted; supports `--deactivate` to disable and revoke all active sessions.)
- **Session & Token Lifecycle**:
  - `POST /api/auth/login`: Verifies Argon2id hash, enforces in-memory sliding-window rate limit (`LOGIN_RATE_LIMIT_ATTEMPTS=5` per `LOGIN_RATE_LIMIT_WINDOW_S=60`), sets `HttpOnly`, `SameSite=Lax` JWT cookie (`sjit_session`, `PyJWT==2.10.1`, `HS256`).
  - `POST /api/auth/logout`: Clears cookie and increments `admin_users.token_version` in PostgreSQL, immediately revoking all prior tokens for that user.
  - `GET /api/auth/me`: Returns `{ username }` for active session.
  - Protected endpoints: `/api/buses`, `/api/buses/{bus_id}`, `/api/positions/latest`, and `WS /ws/telemetry` (authenticated via HttpOnly cookie or `Authorization: Bearer` header—never URL query strings; unauthenticated WS closed with `4401`).
  - `/api/health` remains public for container healthchecks and exposes no credentials.
- **CORS**: `allow_credentials=True` restricted to explicit `ALLOWED_ORIGINS` (never `*`).
- **Mock mode**: `VITE_DATA_SOURCE=mock` remains fully functional with zero login barrier.

---

## 5. Local MQTT TLS (Port 8883)

- Listener `8883` in `mosquitto/config/mosquitto.conf` requires TLS v1.2+ (`ca.crt`, `server.crt`, `server.key`) and is bound to `127.0.0.1:8883` in `compose.yaml`.
- Private keys and certificates are excluded from Git via `.gitignore` (`mosquitto/certs/*.crt`, `*.key`, `*.srl`, `*.csr`, `*.cnf`).
- Generate/renew local dev CA and server certs (SAN: `DNS:mosquitto,DNS:localhost,IP:127.0.0.1`):
  ```powershell
  .\mosquitto\certs\generate_dev_certs.ps1
  ```
- `simulator/mqtt_publisher.py` supports `--tls --ca-certs mosquitto\certs\ca.crt --port 8883` with `ssl.CERT_REQUIRED` (server certificate verification enabled).
- **Hardware note**: Production HTTPS/WSS reverse proxy (Nginx) is deferred to B8. Physical SIMCom A7672S TLS cipher/CA compatibility remains pending hardware datasheet verification.

---

## 6. Remaining Production Risks

1. **In-memory login rate limiter**: Resets on container restart and is per-process (acceptable for single-worker MVP).
2. **Ephemeral dev JWT secret**: If `JWT_SECRET_KEY` is omitted from `.env`, an ephemeral key is generated on startup (invalidating sessions across restarts); production `.env` must set a persistent 32+ byte secret and `AUTH_COOKIE_SECURE=true` behind HTTPS.
3. **Crash after DB commit before MQTT ack**: Results in QoS 1 redelivery on reconnect; handled idempotently by duplicate rejection (`(device_id, sequence)`), though `payload_hash` reboot disambiguation is pending embedded sign-off.
4. **In-memory `2000`-item ingest queue**: Sustained DB outages exceeding queue capacity drop newest incoming readings (`queue_dropped`), while unacked QoS 1 packets remain eligible for broker redelivery up to Mosquitto's `max_queued_messages`.
