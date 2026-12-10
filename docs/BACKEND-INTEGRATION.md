# SJIT Smart Fleet Management — Local Backend Integration Guide (B2–B5)

End-to-end local pipeline:

```text
simulator/mqtt_publisher.py (1..120 buses)
  ──(MQTT QoS 1, sjit/fleet/{bus_id}/telemetry)──> Eclipse Mosquitto (127.0.0.1:1883)
  ──(Paho MQTT -> bounded asyncio.Queue)─────────> FastAPI TelemetryIngestor
  ──(async SQLAlchemy + Psycopg 3)───────────────> PostgreSQL 17.5 + PostGIS 3.5
  ──(committed readings + 10s heartbeat)─────────> /ws/telemetry & /api/* (127.0.0.1:8000)
  ──(VITE_DATA_SOURCE=live)──────────────────────> React Dashboard (http://localhost:5173)
```

---

## 1. Start the Docker Backend Stack (PowerShell 5.1)

From `D:\SMF`:

```powershell
# 1. Validate Compose config
docker compose config

# 2. Start PostgreSQL + PostGIS, Mosquitto, and FastAPI backend
docker compose up -d --build

# 3. Run Alembic migrations
docker compose exec -T backend alembic upgrade head

# 4. Seed 120 development buses and 120 devices (idempotent, no telemetry)
docker compose exec -T backend python -m app.db.seed

# 5. Verify container health and /api/health
docker compose ps
(Invoke-WebRequest -Uri "http://127.0.0.1:8000/api/health" -UseBasicParsing).Content
```

*(Keep `pgadmin` stopped unless needed so WSL memory stays well under the 3 GB limit.)*

---

## 2. Run the Standalone MQTT Publisher (120 Buses)

In a separate PowerShell terminal:

```powershell
cd D:\SMF\simulator
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# Publish 120 buses staggered across 5s intervals (~24 readings/s)
python mqtt_publisher.py --buses 120
```

Supported flags:
- `--buses 1|10|30|60|120` (default `120`)
- `--duration <seconds>` (optional finite run; `0` = continuous)
- `--inject-faults` (periodically sends duplicate, invalid coordinate, and `gps_valid=false` packets)

---

## 3. Connect the React Dashboard in Live Mode

Create `D:\SMF\web\.env.local`:

```env
VITE_DATA_SOURCE=live
VITE_API_BASE_URL=http://127.0.0.1:8000
```

Start the frontend:

```powershell
cd D:\SMF\web
npm.cmd run dev
```

Open `http://localhost:5173/` and verify **Connected** / **Live connected** and **120 of 120 buses** moving on the map.

---

## 4. Stop & Restore Mock Mode

1. Stop `mqtt_publisher.py` and `npm.cmd run dev` with `Ctrl+C`.
2. Remove `D:\SMF\web\.env.local` to restore default `mock` mode:
   ```powershell
   Remove-Item -Path "D:\SMF\web\.env.local" -Force -ErrorAction SilentlyContinue
   ```
3. Stop Docker services (preserves `postgres_data` and `mosquitto_data` volumes):
   ```powershell
   cd D:\SMF
   docker compose down
   ```

---

## 5. Troubleshooting

- **`/api/health` returns `503` with `mqtt: "disconnected"`**: Check `docker compose ps` and `docker compose logs mosquitto`.
- **`rejected_unregistered` increments**: Run `docker compose exec -T backend python -m app.db.seed` so `BUS_001`..`BUS_120` and `DEV_001`..`DEV_120` exist in PostgreSQL.
- **Anonymous MQTT publish fails**: Expected (`allow_anonymous false`); use `sjit_sim` / `sjit_sim_dev` from `.env.example`.
- **401 Unauthorized on `/api/buses` or `/api/positions/latest`**: Provision an admin user (`docker compose exec backend python -m app.db.provision_admin --username sjit_admin`) and sign in via `POST /api/auth/login` or the dashboard login screen (`live` mode).
- **Local MQTT TLS (8883)**: Run `.\mosquitto\certs\generate_dev_certs.ps1` once before starting Mosquitto, then pass `--tls --ca-certs mosquitto\certs\ca.crt --port 8883` to `simulator/mqtt_publisher.py`. See `docs/SECURITY-AND-RELIABILITY.md`.
