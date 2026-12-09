# SJIT Smart Fleet Management — Demo Guide

> **Note:** The simulator in `simulator/` is an isolated local integration test server for demonstration and verification. It is **not** the production backend.

---

## 1. Prerequisites (Windows PowerShell 5.1)

- **Node.js** (with `npm.cmd`) installed for `web/`
- **Python 3.11+** installed for `simulator/`
- Two PowerShell 5.1 terminals (or one for mock mode)

---

## 2. Mock-Mode Demonstration (Frontend Only)

Mock mode runs entirely in the browser with no backend required (`VITE_DATA_SOURCE=mock` by default).

```powershell
cd D:\SMF\web
npm.cmd install
npm.cmd run dev
```

Open `http://localhost:5173/` in Chrome or Edge.

### What to Show in Mock Mode
1. **Default Dashboard**: 10 buses moving along Chennai demo corridors (`OMR Express`, `Velachery - Sholinganallur`).
2. **Demo Controls**: Click **Mock feed** in the top-right header:
   - Scale fleet to **120** buses (`10 / 30 / 60 / 120`) and observe `~24/s` reading rate at `1x` speed.
   - Toggle playback speed (`1x / 2x / 5x`).
   - Inject faults (`Duplicate packets`, `Delayed out-of-order packets`, `Invalid coordinates`, `GPS invalid periods`, `Silent bus`) and watch diagnostic counters + `Alerts` bell/toasts.
   - Click **Simulate network drop (20s)** to pause mock telemetry and watch buses transition to `Stale GPS`.
   - Click **Reset** to restore defaults.
3. **Map & Vehicle Controls**: Click any bus marker or list row to open the floating details card, toggle **Follow bus**, click **Copy location**, toggle **Hide/Show routes**, click **Fit all**, and toggle **Light / Dark** theme.

---

## 3. Live-Mode Demonstration (120 Buses via FastAPI Simulator)

### Terminal 1 — Start the Simulator (`127.0.0.1:8080`)

```powershell
cd D:\SMF\simulator
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app:app --host 127.0.0.1 --port 8080
```

*(If PowerShell blocks script activation in the current session, run `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` before `.\.venv\Scripts\Activate.ps1`.)*

### Terminal 2 — Configure and Start the Frontend (`localhost:5173`)

Create `D:\SMF\web\.env.local`:

```env
VITE_DATA_SOURCE=live
VITE_API_BASE_URL=http://localhost:8080
```

Start Vite:

```powershell
cd D:\SMF\web
npm.cmd run dev
```

Open `http://localhost:5173/`. Verify:
- Header displays **Connected** (no **Mock feed** button).
- Sidebar bottom displays **Live connected**.
- Fleet summary shows **120** buses with registration numbers (`TN-09-SJ-0001` .. `TN-09-SJ-0120`).

---

## 4. FastAPI Documentation & Health Endpoints

With the simulator running on `127.0.0.1:8080`:

- **Swagger UI**: `http://127.0.0.1:8080/docs`
- **Health Check**: `http://127.0.0.1:8080/api/health`
- **Bus Metadata**: `http://127.0.0.1:8080/api/buses`
- **Latest Snapshot**: `http://127.0.0.1:8080/api/positions/latest`
- **Simulator Status (test-only)**: `http://127.0.0.1:8080/sim/status`

---

## 5. Fault Injection & Automatic Recovery Demonstration

All fault endpoints under `/sim/*` are test-only harness controls:

- **Forced WebSocket Disconnect & Automatic Recovery**:
  ```powershell
  Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8080/sim/ws-drop"
  ```
  Observe the header transition to **Reconnecting** and automatically recover to **Connected** with snapshot reload.

- **GPS Invalid & Silent Bus (>60s Offline) Transitions**:
  ```powershell
  Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8080/sim/config" `
    -ContentType "application/json" `
    -Body '{"faults":{"gps_failure":true,"device_silence":true}}'
  ```
  `BUS_004` shows **Stale GPS** (`gps_valid: false`, marker stays put); `BUS_005` transitions to **Stale GPS** (>15s) and **Offline** (>60s). Restore with `'{"faults":{}}'`.

- **Feed Stale Warning (>30s Without Telemetry or Heartbeats)**:
  ```powershell
  Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8080/sim/config" `
    -ContentType "application/json" `
    -Body '{"faults":{"feed_silence":true}}'
  ```
  After 30 seconds, **Feed stale** appears in the header and sidebar. Restore with `'{"faults":{"feed_silence":false}}'`.

---

## 6. Troubleshooting

- **Port `8080` already in use**: Check `netstat -ano | Select-String "8080"` and stop the existing process before starting `uvicorn`.
- **Dashboard still shows `Mock feed`**: Ensure `D:\SMF\web\.env.local` exists with `VITE_DATA_SOURCE=live` and restart `npm.cmd run dev`.
- **Map tiles fail to load**: Check internet access to `tiles.openfreemap.org`; the bus list, summary counts, and vehicle details panel remain usable even if map tiles are blocked.

---

## 7. Stopping Both Servers & Restoring Mock Mode

1. Press `Ctrl+C` in both PowerShell terminals (Uvicorn and Vite).
2. Remove `D:\SMF\web\.env.local` so the dashboard defaults back to `mock` mode:
   ```powershell
   Remove-Item -Path "D:\SMF\web\.env.local" -Force -ErrorAction SilentlyContinue
   ```
