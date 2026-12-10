# SmartFleet MQTT Testing Guide

Serial setup:
- `DEBUG_MODE 1` = Arduino IDE Serial Monitor at **115200** baud (A7672S **disconnected** from D0/D1; no SIM needed).
- `DEBUG_MODE 2` = external USB-UART adapter on D6 at **57600** baud (A7672S connected to D0/D1, SIM fitted).

---

## TEST 1 – Arduino + USB Serial MQTT Bridge (No SIM)
Default `Config.h`: `TEST_MODE 0`, `DEBUG_MODE 1`, `LTE_APN ""`.
1. Disconnect A7672S from D0/D1; keep NEO-6M TXD on D4, LCD on A4/A5, LED on D7.
2. Upload to Arduino UNO and open Serial Monitor at **115200** baud.
3. Expected startup output:
   ```
   SmartFleet MQTT firmware start
   BUS=BUS_001 DEV=DEV_001 TOPIC=sjit/fleet/BUS_001/telemetry TEST_MODE=0 DEBUG_MODE=1 LTE_ENABLED=0
   LTE: disabled (USB Serial MQTT bridge active; no SIM required)
   LCD: initialised
   GNSS: NEO-6M, listening at 9600
   ```
4. While searching indoors/cold start:
   - LCD: `GPS: SEARCHING` / `USB: MQTT READY`
   - LED: slow blink (500 ms)
   - Serial every 5 s: `TICK: no GPS fix (chars=... ok=... sats=...)`
5. Once NEO-6M gets a valid sky fix:
   - LCD: `GPS: FIXED` / `DATA: SENT` (2.5 s) then `USB: MQTT READY`
   - LED: solid with brief 150 ms pulse on each publish
   - Serial every 5 s:
     `MQTT_PUB sjit/fleet/BUS_001/telemetry {"schema_version":1,"bus_id":"BUS_001","device_id":"DEV_001","sequence":1,"latitude":13.082700,"longitude":80.270700,"speed_kmh":0.00,"heading_deg":0.00,"gps_valid":true,"fix_time":"2026-12-10T10:30:00Z","satellites":8,"hdop":1.10}`

## TEST 2 – JSON Self-Test (`TEST_MODE 4`)
Set `TEST_MODE 4`, `DEBUG_MODE 1` and upload. Serial Monitor shows:
- `---- Telemetry self-test (MQTT schema v1) ----`
- 10 `PASS` lines verifying `schema_version`, `bus_id`, `device_id`, `sequence`, `speed_kmh`, `heading_deg`, `gps_valid`, `fix_time`, optional `satellites`/`hdop`, and invalid input rejection.

## TEST 3 – GNSS Diagnostics (`TEST_MODE 2` / `TEST_MODE 1`)
- `TEST_MODE 2`: prints `chars= ok= bad= sats= hdop= fix=YES/NO` once per second.
- `TEST_MODE 1`: dumps raw NMEA (`$GPRMC`, `$GPGGA`, ...).

## TEST 4 – A7672S LTE + MQTT (Once SIM Card Is Inserted)
1. In `Config.h`: set `LTE_APN`, `MQTT_HOST`, `MQTT_PORT`, `MQTT_TLS_ENABLED`, `MQTT_USER`, `MQTT_PASSWORD`, and `CONFIG_PLACEHOLDERS_REPLACED 1`.
2. Set `TEST_MODE 3`, `DEBUG_MODE 2` first to verify `AT`, `CPIN`, registration, `CSQ`, `ATTACH`, and `PDP`.
3. Then set `TEST_MODE 0`, `DEBUG_MODE 2` to publish over `AT+CMQTT*` QoS 1.
   Expected log:
   `MQTT TX start topic=sjit/fleet/BUS_001/telemetry len=...`
   `MQTT TX OK res=0`
