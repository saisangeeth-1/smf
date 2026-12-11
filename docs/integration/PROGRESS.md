# M6 Hardware & Full-System Integration — Progress Journal

- **Repository**: `https://github.com/saisangeeth-1/smf`
- **Base branch**: `origin/feat/mobile-ux-refinement` (`5ebc715`)
- **Integration branch**: `feat/hardware-backend-integration`
- **Workspace**: `D:\SMF-Integration\smf` (consolidated with `firmware/` inside the Git repository)

## Environment Discovery (Teammate Windows Laptop)
- **OS / Hardware**: Windows, 22 logical processors, ~15.4 GiB RAM, C: 81.7 GB free, D: 219 GB free.
- **Tooling verified**:
  - `git` 2.56.1
  - `Python` 3.12.10 (`backend\.venv`) & `Python` 3.15.3
  - `Node` v26.14.0 / `npm` 11.21.3
  - `Arduino IDE` bundled `arduino-cli.exe` (`arduino:avr` 1.8.7; `TinyGPSPlus@1.0.3`, `LiquidCrystal I2C@1.1.2`)
  - `Docker` 29.10.1 + `WSL2` (`docker-desktop` v2): `com.docker.service` is `Stopped` (`Manual`), `docker-desktop` WSL distro is `Stopped`, and `Docker Desktop.exe` exited with `0x40010004` when launched non-interactively. Starting `com.docker.service` / Docker Desktop requires an Administrator/interactive Windows session.
- **Serial / Hardware**: Only Bluetooth virtual COM ports (`COM3`–`COM6`, `COM8`, `COM9`) present; no physical Arduino UNO, NEO-6M, or A7672S SIM connected.

## Completed Work (M6 + M6.1)
1. **M6.1 Repository Consolidation**:
   - Consolidated the updated MQTT firmware and bridge into `smf/firmware/`:
     - `firmware/SmartFleet_Embedded/` (with `SmartFleet_Embedded.ino` matching the folder name)
     - `firmware/serial_mqtt_bridge.py`
     - `firmware/test_serial_mqtt_bridge.py`
   - Verified `Config.h` and `serial_mqtt_bridge.py` contain only safe local dev placeholders (`127.0.0.1`, `sjit_sim`, `sjit_sim_dev`, blank `LTE_APN`, `CONFIG_PLACEHOLDERS_REPLACED 0`).
2. **M6.0 Firmware & Bridge Hardening**:
   - **Dual-slot (A/B) EEPROM sequence persistence (`SmartFleet_Embedded.ino`)**: Alternating ping-pong slots (`SeqEepromRecord` with magic + checksum) written once per boot and once every 256 readings (~21 min) with modular `uint32_t` wrap-around check, preventing power-cut corruption and post-reboot `is_exact_duplicate` collisions.
   - **GPS-loss heartbeat (`SmartFleet_Embedded.ino`, `Telemetry.cpp`)**: Retains `lastValidFix` after a genuine fix so subsequent GPS loss emits `"gps_valid":false` with `"speed_kmh":0.00` (keeping the bus online as `stale` instead of `offline`). Startup before any fix never fabricates coordinates or timestamps.
   - **USB bridge ACK/NACK (`SmartFleet_Embedded.ino`, `serial_mqtt_bridge.py`)**: Replaced blind `DATA: SENT` on `Serial.println` with `BRIDGE_ACK <seq>` / `BRIDGE_NACK <seq>` after Mosquitto QoS 1 `PUBACK`, plus canonical topic/payload validation, explicit bounded-queue overflow `NACK`s, async MQTT reconnects, and credential-free stage logging.
3. **M6.4 Mobile Live Auth & TypeScript Fix**:
   - Updated `POST /api/auth/login` (`backend/app/api/routes.py`) to return `access_token` in JSON only when `X-Auth-Mode: bearer` is sent (preserving web `HttpOnly` cookie isolation), and updated `mobile/src/services/authClient.ts` to send `X-Auth-Mode: bearer` and persist the token in `SecureStore`.
   - Generated gitignored `mobile/expo-env.d.ts` (`/// <reference types="expo/types" />`), resolving the 2 `tsc --noEmit` CSS module errors in `animated-icon.web.tsx` and `theme.ts`.
4. **Regression & Integration Tests**:
   - Added `backend/tests/test_m6_integration.py` covering firmware schema + GPS-loss validation, web cookie vs native bearer login, `/api/auth/me`, `/ws/telemetry`, token expiry, and logout `token_version` revocation.
   - Added `firmware/test_serial_mqtt_bridge.py`.

## Next Actions (Requires Manual / Hardware Steps)
1. **Docker Desktop (Admin/GUI)**: Start `com.docker.service` as Administrator (`Start-Service com.docker.service`) and open Docker Desktop, then run `docker compose up -d --build`, `alembic upgrade head`, `seed --count 120`, `provision_admin`, and full `backend/tests` without `SKIP_DB_TESTS=1`.
2. **Physical Arduino + NEO-6M**: Connect UNO via USB, flash `TEST_MODE=4` then `TEST_MODE=0, DEBUG_MODE=1`, obtain an outdoor GNSS fix, and run `serial_mqtt_bridge.py` to verify live `BUS_001` ingestion on Web and Mobile (via `adb reverse`).
3. **Physical A7672S LTE + SIM**: Configure `Config.h` (`LTE_APN`, public TLS `MQTT_HOST`, port `8883`, per-device credentials, CA cert) and verify `TEST_MODE=3` and `TEST_MODE=0, DEBUG_MODE=2`.


## M6.7 continuation

See the [M6.7 runbook](../hardware/PHYSICAL-LTE-INTEGRATION.md) for the integrated firmware, current build measurements, isolated PostGIS and Mosquitto verification, and the outstanding physical acceptance checks.
