# SJIT Smart Fleet Management — Production Backend (B0)

FastAPI + Uvicorn + Pydantic Settings foundation for the SJIT Smart Fleet Management backend.

> **Milestone B0 scope:** Application shell, configuration, structured logging, CORS, `/api/health`, `/docs`, and Docker Compose containerization. PostgreSQL/PostGIS and Mosquitto/MQTT are not implemented yet.

## Windows PowerShell 5.1 — Docker Compose (Recommended)

From repository root `D:\SMF`:

```powershell
docker compose config
docker compose up -d --build
docker compose ps
docker compose logs -f backend
```

Verify endpoints:
- Health: `http://127.0.0.1:8000/api/health`
- Swagger UI: `http://127.0.0.1:8000/docs`

Stop the backend:

```powershell
docker compose down
```

## Local Development Without Docker (Optional)

```powershell
cd D:\SMF\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Run tests:

```powershell
cd D:\SMF\backend
.\.venv\Scripts\Activate.ps1
pytest -v
```
