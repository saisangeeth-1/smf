# SmartFleet_Embedded (MQTT Edition)

Arduino UNO R3 firmware: u-blox NEO-6M (GY-GPS6MV2) GNSS + A7672S LTE (native `AT+CMQTT*`) or USB Serial MQTT bridge → `smf-main` Mosquitto + FastAPI backend, with 16×2 I²C LCD and one status LED.

**Status:** compiles for Arduino UNO (ATmega328P) in all test/debug modes. While no SIM card is installed (`LTE_APN ""` and `DEBUG_MODE 1`), `TEST_MODE 0` runs the full GNSS → Telemetry → LCD/LED pipeline and streams `MQTT_PUB <topic> <json>` lines over USB Serial (`115200` baud) so a PC bridge can forward live readings to the backend. When a SIM card is inserted, configure `LTE_APN` and `MQTT_HOST`/`MQTT_USER`/`MQTT_PASSWORD`, set `CONFIG_PLACEHOLDERS_REPLACED 1`, and switch to `DEBUG_MODE 2` (or `0`) for direct A7672S `AT+CMQTT*` QoS 1 publishing.

Measured on the AVR core (static memory, before stack):

| Build | Flash | SRAM |
|---|---|---|
| `TEST_MODE 0`, `DEBUG_MODE 1` (USB Serial MQTT bridge, no SIM) | 18.1 KB (56%) | 1186 B (57%) |
| `TEST_MODE 0`, `DEBUG_MODE 2`, `MQTT_TLS_ENABLED 1` (full LTE MQTT) | 25.6 KB (79%) | 1579 B (77%) |

---

## 1. Architecture & Backend Contract (`smf-main`)

```
GNSS ──UART(9600)──► SoftwareSerial D4/D5 ─► TinyGPSPlus ─► GnssFix snapshot
                                                              │ every 5 s
                                                              ▼
                       Telemetry (validate + MQTT JSON v1, fixed buffer)
                                                              │
                       ┌── LTE_ENABLED == 0 (DEBUG_MODE 1) ───┴── LTE_ENABLED == 1 ──┐
                       ▼                                                              ▼
           USB Serial (115200)                                         A7672S (D0/D1, AT+CMQTT*)
        MQTT_PUB <topic> <json>                                       MQTT QoS 1 (TCP 1883 / TLS 8883)
```

- **Topic:** `sjit/fleet/BUS_001/telemetry` (`MQTT_TOPIC_PREFIX "/" BUS_ID "/telemetry"`, QoS `1`)
- **Identity (`Config.h`):** `BUS_ID = "BUS_001"`, `DEVICE_ID = "DEV_001"` (matches `smf-main/backend/app/db/seed.py`)
- **Payload (`TelemetryInboundSchema`):**
  ```json
  {
    "schema_version": 1,
    "bus_id": "BUS_001",
    "device_id": "DEV_001",
    "sequence": 1,
    "latitude": 13.082700,
    "longitude": 80.270700,
    "speed_kmh": 0.00,
    "heading_deg": 0.00,
    "gps_valid": true,
    "fix_time": "2026-12-10T10:30:00Z",
    "satellites": 8,
    "hdop": 1.10
  }
  ```
- **Telemetry rules:** Every 5 s capture the latest valid fix; no fix → nothing queued (never fabricates coordinates); out-of-range lat/lon, `(0,0)`, or implausible date is rejected; duplicate GNSS epochs are skipped; monotonic `sequence` increments per reading; on LTE failure the latest unsent reading is retained with exponential back-off (5 → 10 → 20 → 40 → 60 s).

## 2. Files

| File | Responsibility |
|---|---|
| `SmartFleet_Embedded.ino` | Setup, main loop, telemetry scheduling, USB Serial `MQTT_PUB` / LTE dispatch, LED/LCD logic |
| `Config.h` | Pins, `BUS_ID`/`DEVICE_ID`, MQTT broker settings, blank `LTE_APN`, timings, test/debug mode |
| `GNSS.h/.cpp` | SoftwareSerial RX, baud detection, NMEA parsing (position, speed, course/heading, sats, HDOP) |
| `LTE.h/.cpp` | Non-blocking A7672S AT command engine + SIMCom `AT+CMQTT*` QoS 1 state machine |
| `Telemetry.h/.cpp` | MQTT schema v1 JSON generation, field validation, range clamping, self-test (`TEST_MODE 4`) |
| `LCD_Status.h/.cpp` | 16×2 I²C LCD init & change-only row updates |
| `LED_Status.h/.cpp` | Non-blocking LED patterns |
| `Debug.h` | Debug routing (`DEBUG_MODE 1` USB / `DEBUG_MODE 2` D6 SoftwareSerial) |

## 3. Libraries & Board Setup

Arduino IDE 2 → Library Manager:
- **TinyGPSPlus** (Mikal Hart)
- **LiquidCrystal I2C** (Frank de Brabander)
- **SoftwareSerial**, **Wire** (bundled)

Board: **Tools → Board → Arduino AVR Boards → Arduino Uno**.
Put files inside a folder named `SmartFleet_Embedded`.

## 4. Wiring

| UNO | Connection | Notes |
|---|---|---|
| D0 (RX) | A7672S TXD | **Disconnect while using `DEBUG_MODE 1` / uploading over USB** |
| D1 (TX) | A7672S RXD | Same |
| D4 | GNSS TXD | NEO-6M 3.3 V TX |
| D5 | GNSS RXD | Optional (only for `GNSS_REDUCE_NMEA`) |
| D7 | LED + 220–330 Ω | |
| A4 / A5 | LCD SDA / SCL | I²C 0x27 (or 0x3F) |
| GND | Common GND | |

## 5. Switching from USB Bridge (No SIM) to LTE (With SIM)

Currently `Config.h` leaves `LTE_APN ""` blank and `DEBUG_MODE 1` (`LTE_ENABLED 0`) because no SIM is inserted.
When you insert a SIM card:
1. Set `LTE_APN` in `Config.h` to your carrier APN (e.g. `"airtelgprs.com"` or `"jionet"`).
2. Set `MQTT_HOST`, `MQTT_PORT`, `MQTT_TLS_ENABLED`, `MQTT_USER`, `MQTT_PASSWORD` to your reachable broker.
3. Set `CONFIG_PLACEHOLDERS_REPLACED` to `1`.
4. Set `DEBUG_MODE` to `2` (D6 debug adapter) or `0` (silent), upload with A7672S disconnected from D0/D1, then reconnect A7672S to D0/D1.

## 6. Unverified A7672S AT+CMQTT Commands

Basic 3GPP commands (`AT`, `ATE0`, `AT+CPIN?`, `AT+CSQ`, `AT+CEREG?/CGREG?/CREG?`, `AT+CGATT`, `AT+CGDCONT`) are standard. SIMCom A76xx MQTT/TLS commands (`AT+CSSLCFG`, `AT+CMQTTSTART`, `AT+CMQTTACCQ`, `AT+CMQTTSSLCFG`, `AT+CMQTTCONNECT`, `AT+CMQTTTOPIC`, `AT+CMQTTPAYLOAD`, `AT+CMQTTPUB`) must be verified on your physical A7672S module in `TEST_MODE 3` / `TEST_MODE 0` once a SIM is fitted.
