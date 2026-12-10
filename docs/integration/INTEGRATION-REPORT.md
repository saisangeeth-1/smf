# M6 / M6.1 Integration Report — Smart Fleet Management System (SJIT)

- **Branch**: `feat/hardware-backend-integration` (from `feat/mobile-ux-refinement` @ `5ebc715`)
- **Date**: 2026-12-10

---

## 1. Status Matrix (Strict Evidence Classification)

| Component / Milestone | Status | Evidence & Notes |
|---|---|---|
| Repository consolidation (`smf/firmware/`) | **Implemented** | Consolidated `SmartFleet_Embedded/`, `serial_mqtt_bridge.py`, and `test_serial_mqtt_bridge.py` into Git repo; dev placeholders only. |
| Dual-slot A/B EEPROM sequence persistence (`SmartFleet_Embedded.ino`) | **Implemented & Compiled** | `SEQ_BLOCK_SIZE = 256` ping-pong slots; power-loss safe; compiled across all 6 `TEST_MODE`s. |
| GPS-loss `gps_valid: false` heartbeat (`Telemetry.cpp`, `.ino`) | **Implemented & Compiled** | Retains `lastValidFix` after first fix; emits `gps_valid:false`, `speed_kmh:0.00`; never fabricates startup fix. |
| USB `BRIDGE_ACK`/`BRIDGE_NACK` handshake & bridge hardening | **Implemented & Automatically Tested** | 4/4 unit tests in `firmware/test_serial_mqtt_bridge.py` passed; explicit overflow `NACK`s. |
| Mobile native `X-Auth-Mode: bearer` login, expiry & revocation | **Implemented & Automatically Tested** | `backend/tests/test_m6_integration.py` passed (web cookie vs bearer, `/api/auth/me`, `/ws/telemetry`, expiry, logout revocation). |
| Mobile TypeScript CSS module fix (`mobile/expo-env.d.ts`) | **Implemented & Automatically Tested** | `tsc --noEmit` 0 errors, `expo lint` 0 errors/warnings, `vitest` 4/4 passed, `expo-doctor` 20/20 passed. |
| Backend unit/API/security tests (`backend/tests`) | **Automatically Tested (Partial)** | **15 passed, 9 skipped** (`SKIP_DB_TESTS=1`; PostgreSQL/Docker daemon unavailable). |
| Simulator tests (`simulator/tests`) | **Automatically Tested** | **16/16 passed** (120-bus rate, fault injection, WS fanout). |
| Web dashboard (`web/`) | **Automatically Tested & Built** | `typecheck` (0 errors), `lint` (0 errors), `vitest` **61/61 passed**, `vite build` succeeded (722 ms). |
| Docker Compose live stack (`postgres`, `mosquitto`, `backend`) | **Blocked** | `com.docker.service` stopped (`Manual`); `Docker Desktop.exe` exited `0x40010004` non-interactively; requires Admin/GUI start. |
| Physical Arduino + NEO-6M outdoor GNSS fix & USB bridge E2E | **Blocked / Not Attempted** | No physical Arduino USB COM port connected in this session. |
| Physical Android device live backend sync | **Not Attempted** | Pending live Docker backend + ADB device session. |
| Physical A7672S LTE + SIM + TLS 8883 test | **Blocked / Not Attempted** | No SIM card, physical A7672S test bench, or public TLS broker configured. |

---

## 2. Firmware / Backend Compatibility Matrix

| Field / Behaviour | Firmware (`Telemetry.cpp` / `Config.h`) | Bridge (`serial_mqtt_bridge.py`) | Backend (`ingest.py`) | Notes |
|---|---|---|---|---|
| Topic | `sjit/fleet/BUS_001/telemetry` | Validates `sjit/fleet/<bus_id>/telemetry` | `extract_bus_id_from_topic` | Exact match; `bus_id` must match payload. |
| `schema_version` | `1` | Requires `1` | Requires `1` | Exact match. |
| `sequence` | `uint32_t`, A/B EEPROM-backed 256-block | `int >= 0` | `int >= 0`, `(device_id, sequence)` dedupe | Reboot-safe without 5 s EEPROM wear. |
| `latitude` / `longitude` | `D.dddddd`, rejects `(0,0)` | Finite, in range, not `(0,0)` | Finite, in range, not `(0,0)` | `gps_valid:false` preserves prior DB coords. |
| `speed_kmh` / `heading_deg` | Clamped `0..200` / `0..360` | Validated `0..200` / `0..360` | Validated `0..200` / `0..360` | `gps_valid:false` forces `speed_kmh: 0.00`. |
| `fix_time` | `"YYYY-MM-DDTHH:MM:SSZ"` | Non-empty string | TZ-aware ISO 8601, `<= +5m` | Backend adds `received_at`. |
| `satellites`, `hdop` | Optional (`satsValid`, `hdopValid`) | Ignored/passed through | Accepted & validated (`ge=0`) | Not persisted in `latest_positions` or re-emitted on WS. |

---

## 3. Compiled Firmware Footprint (`arduino:avr:uno`, `arduino-cli`, from `smf/firmware/SmartFleet_Embedded/`)

| Build Configuration | Flash Used | SRAM Used (Free) |
|---|---|---|
| `TEST_MODE=0 DEBUG_MODE=1` (USB Bridge) | 20,058 B (62%) | 1,294 B (63% / 754 B free) |
| `TEST_MODE=4 DEBUG_MODE=1` (JSON Self-Test) | 19,466 B (60%) | 1,126 B (54% / 922 B free) |
| `TEST_MODE=2 DEBUG_MODE=1` (GNSS Parsed) | 15,308 B (47%) | 852 B (41% / 1,196 B free) |
| `TEST_MODE=1 DEBUG_MODE=1` (GNSS Raw) | 10,866 B (33%) | 834 B (40% / 1,214 B free) |
| `TEST_MODE=3 DEBUG_MODE=2` (LTE Bring-Up) | 17,728 B (54%) | 1,167 B (56% / 881 B free) |
| `TEST_MODE=0 DEBUG_MODE=0 MQTT_TLS_ENABLED=1` | 24,236 B (75%) | 1,506 B (73% / 542 B free) |
