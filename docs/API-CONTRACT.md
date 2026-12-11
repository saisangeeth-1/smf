# API-CONTRACT.md — Telemetry and Dashboard API (v1, DRAFT)

Status: **proposed**. Must be confirmed by the backend team and the STM32/embedded team
before integration. Items marked **[CONFIRM]** are open decisions.

## 1. Telemetry message (device -> backend)

```json
{
  "schema_version": 1,
  "bus_id": "BUS_012",
  "device_id": "DEV_012",
  "sequence": 1251,
  "latitude": 12.8705,
  "longitude": 80.2257,
  "speed_kmh": 42.5,
  "heading_deg": 135,
  "gps_valid": true,
  "fix_time": "2026-12-08T04:30:00Z"
}
```

| Field | Type | Required | Notes |
|---|---|---|---|
| schema_version | integer | yes | Currently `1` |
| bus_id | string | yes | Stable bus identifier, e.g. `BUS_012` |
| device_id | string | yes | Hardware unit identifier |
| sequence | integer | yes | Increments per reading; may reset on reboot |
| latitude | number | yes | -90..90, decimal degrees |
| longitude | number | yes | -180..180, decimal degrees |
| speed_kmh | number | yes | >= 0 |
| heading_deg | number | yes | 0..360 |
| gps_valid | boolean | yes | false = no valid fix; position must not be trusted |
| fix_time | string (ISO 8601 UTC) | yes | Time of the GPS fix (from GNSS time) |
| satellites | integer | optional | Satellites used **[CONFIRM]** |
| hdop | number | optional | Accuracy indicator **[CONFIRM]** |
| battery_v / signal_rssi | number | optional | Device health **[CONFIRM]** |

Added by the backend, never by the device:

| Field | Type | Notes |
|---|---|---|
| received_at | string (ISO 8601 UTC) | Server receive time. Used for "device contact" age |

Bus metadata lives in the authenticated `GET /api/buses` response. An enrolled bus can appear there before its first reading. `GET /api/positions/latest` contains only buses with stored positions. Clients show a bus with no reading as offline and omit its map marker.

## 2. Validation (applied by backend AND dashboard)

- Coordinates in range, finite numbers, not both exactly 0.
- `speed_kmh` between 0 and 200. `heading_deg` between 0 and 360.
- `fix_time` parseable and not far in the future (> 5 min ahead = reject) **[CONFIRM]**.
- Unknown fields are ignored, missing required fields reject the message.
- Duplicate (`device_id` + `sequence`) -> ignore.
- Older `fix_time` than the stored position for that bus -> ignore for position.

## 3. REST endpoints (backend -> dashboard)

| Method | Path | Purpose | Status |
|---|---|---|---|
| GET | `/api/health` | Backend liveness | MVP |
| GET | `/api/buses` | List of buses with metadata | MVP |
| GET | `/api/buses/:id` | One bus's metadata | MVP |
| GET | `/api/positions/latest` | Latest known position per bus (snapshot) | MVP |
| GET | `/api/routes/:id` | Stored route geometry (GeoJSON LineString) | After MVP |
| GET | `/api/buses/:id/history` | Past positions | After MVP |

### `GET /api/routes/:id` response (After MVP)

```json
{
  "id": "ROUTE_1",
  "name": "OMR Express",
  "colour": "#2563EB",
  "geometry": {
    "type": "LineString",
    "coordinates": [[80.2476, 13.0063], [80.2528, 12.9852]]
  }
}
```

`colour` is optional; if omitted, the dashboard falls back to a default route colour.

### `GET /api/positions/latest` response

```json
{
  "server_time": "2026-12-08T04:30:05Z",
  "positions": [
    {
      "bus_id": "BUS_012",
      "device_id": "DEV_012",
      "sequence": 1251,
      "latitude": 12.8705,
      "longitude": 80.2257,
      "speed_kmh": 42.5,
      "heading_deg": 135,
      "gps_valid": true,
      "fix_time": "2026-12-08T04:30:00Z",
      "received_at": "2026-12-08T04:30:01Z"
    }
  ]
}
```

`server_time` is required: the dashboard uses it to correct for a wrong local clock.

### `GET /api/buses` item

```json
{
  "bus_id": "BUS_012",
  "registration": "TN-00-XX-0000",
  "route_name": "Route 12",
  "device_id": "DEV_012"
}
```

Sensitive data (driver phone numbers, personal details) is NOT part of the MVP response.

## 4. WebSocket (backend -> dashboard) **[CONFIRM]**

URL: `/ws/telemetry`

Server pushes one message per accepted reading:

```json
{
  "type": "position",
  "data": { "...same fields as one item in positions[]..." }
}
```

Optional heartbeat so the dashboard can tell "no buses moving" from "feed dead":

```json
{ "type": "heartbeat", "server_time": "2026-12-08T04:30:10Z" }
```

Dashboard behaviour:

1. Load `GET /api/positions/latest`.
2. Open WebSocket and apply `position` messages.
3. On disconnect: show "Reconnecting", retry with backoff (1, 2, 4 ... max 30 s).
4. On reconnect: reload the snapshot first, then resume messages.
5. No message and no heartbeat for 30 s: show connection warning.

Fleet REST and WebSocket requests use an administrator session. Web uses the HttpOnly session cookie and the native app can use a bearer token. The backend validates the WebSocket origin against the explicit deployment allowlist; native requests without an Origin still require authentication. A denied upgrade may appear as HTTP 403 to the client. Established sessions can be closed with code 4401 on expiry or revocation.

## 5. Mock and simulator

- The dashboard has a `FleetDataSource` interface with two implementations: `mock` and `live`.
- The standalone simulator in `simulator/` must send the SAME telemetry shape as real devices
  and can include: duplicates, delayed packets, invalid GPS, dropouts, 1 to 120 buses.
- Switching between mock/live is a config value, never a code change in components.

## 6. Open questions

- Transport: MQTT or HTTPS from device to backend? (affects backend only, not this contract)
- Is `fix_time` available from the GNSS NMEA output on the chosen module?
- Final bus ID format and the real route list.
- Auth approach for dashboard users and for the WebSocket.
- Does the backend send a heartbeat?
