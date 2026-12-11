# SmartFleet_Embedded (MQTT Edition)

Arduino UNO R3 firmware: u-blox NEO-6M (GY-GPS6MV2) GNSS + A7672S LTE (native `AT+CMQTT*`) or USB Serial MQTT bridge → `smf-main` Mosquitto + FastAPI backend, with 16×2 I²C LCD and one status LED.

See the [physical LTE integration guide](../../docs/hardware/PHYSICAL-LTE-INTEGRATION.md) for current UNO build sizes, identity assignment, TLS configuration, flashing and backend verification.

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
        MQTT_PUB <topic> <json>                                       MQTT TLS QoS 1 (8883)
```

- **Topic:** `sjit/fleet/BUS_001/telemetry` (`MQTT_TOPIC_PREFIX "/" BUS_ID "/telemetry"`, QoS `1`)
- **Example identity (`DeviceIdentity.h`):** `BUS_ID = "BUS_001"`, `DEVICE_ID = "DEV_001"` (override locally with the actual dedicated registration)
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
- Sample every five seconds. Send only after obtaining a valid fix. During GPS loss, send the last valid coordinates and original fix time with zero speed and `gps_valid:false`. Sequence reservations live in EEPROM. The transport keeps a single publish in flight and the coordinator retains the newest pending sample.

## 2. Files

| File | Responsibility |
|---|---|
| `SmartFleet_Embedded.ino` | Setup, main loop, telemetry scheduling, USB Serial `MQTT_PUB` / LTE dispatch, LED/LCD logic |
| `Config.h` | Build modes, pins, timing and local config loading |
| `GNSS.h/.cpp` | SoftwareSerial RX, baud detection, NMEA parsing (position, speed, course/heading, sats, HDOP) |
| `DeviceIdentity.h` / `Secrets.example.h` | Identity defaults and settings template |
| `LteModem.h/.cpp` | A7672S AT engine, network and TLS setup, monitoring |
| `MqttTransport.h/.cpp` | SIMCom QoS 1 publisher or USB bridge acknowledgement |
| `SequenceManager.h/.cpp` / `ConnState.h/.cpp` | EEPROM reservations, watchdog and backoff |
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

## 5. Choose a transport

Normal LTE uses `TEST_MODE=0` and `DEBUG_MODE=0`. Use `DEBUG_MODE=2` for an external TX-only debug adapter on D6, and `TEST_MODE=3` for bring-up diagnostics. Copy `Secrets.example.h` to the ignored `Secrets.local.h` and follow the runbook to provision the CA and a per-bus credential. For a USB-only session, compile `TEST_MODE=0 DEBUG_MODE=1` and disconnect the A7672S UART. Close the serial monitor before running the Python bridge. A displayed acknowledgement confirms broker progress. Read PostgreSQL separately to confirm ingestion.
