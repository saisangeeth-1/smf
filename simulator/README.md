# SJIT Smart Fleet — Standalone Simulator (M4.4)

Isolated FastAPI + Uvicorn integration test server simulating 1 to 120 college buses on Chennai corridors, implementing the MVP REST + WebSocket contract in `docs/API-CONTRACT.md`.

> This is an isolated integration test server, not the production backend.

## Windows PowerShell 5.1 Setup

```powershell
cd D:\SMF\simulator
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

If PowerShell blocks script activation for the current session:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
```

## Run the Simulator Server

```powershell
cd D:\SMF\simulator
.\.venv\Scripts\Activate.ps1
uvicorn app:app --host 127.0.0.1 --port 8080
```

- Default fleet size: `120` buses reporting every `5` seconds, staggered to ~24 readings/sec.
- WebSocket `/ws/telemetry` broadcasts `position` messages and `10`-second `heartbeat` frames.
- All faults are disabled by default.

## Run Automated Simulator Tests

```powershell
cd D:\SMF\simulator
.\.venv\Scripts\Activate.ps1
pytest
```

## Documented REST & WebSocket Endpoints

- `GET /api/health`
- `GET /api/buses`
- `GET /api/buses/{id}`
- `GET /api/positions/latest`
- `WS /ws/telemetry`

## Simulator Control Endpoints (Test Harness Only)

Not part of `docs/API-CONTRACT.md`:

- `GET /sim/status` — inspect current `bus_count`, active WS clients, `faults`, and ingest stats.
- `POST /sim/config` — change `bus_count` (`1 | 10 | 30 | 60 | 120`) or toggle faults:
  `duplicate_packet`, `out_of_order_packet`, `invalid_coordinates`, `gps_failure`,
  `device_silence`, `ws_disconnection`, `snapshot_failure`, `snapshot_delay_ms`, `sequence_reset`.
- `POST /sim/ws-drop` — disconnect active WebSocket clients to test reconnect/snapshot recovery.

Example PowerShell fault toggle:

```powershell
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8080/sim/config" `
  -ContentType "application/json" `
  -Body '{"bus_count": 120, "faults": {"gps_failure": true, "duplicate_packet": true}}'
```

## Connect the Frontend Dashboard (Live Smoke Test)

Create `D:\SMF\web\.env.local`:

```env
VITE_DATA_SOURCE=live
VITE_API_BASE_URL=http://localhost:8080
```

Start the frontend from `D:\SMF\web`:

```powershell
npm.cmd run dev
```

Remove or revert `D:\SMF\web\.env.local` to return to `mock` mode.
