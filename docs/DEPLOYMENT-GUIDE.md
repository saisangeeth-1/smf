# SJIT Smart Fleet Management — Production Deployment Guide (B8)

## M7 laptop deployment

For the laptop-hosted M7 candidate, use the local loopback Compose and Android instructions in the release guide. [M7 laptop release guide](M7-LAPTOP-RELEASE.md)


> **Distinction**: Local acceptance was verified on Windows 11 + WSL 2 (`3 GB` RAM) using `compose.prod.yaml` at `https://127.0.0.1:8443/` and `127.0.0.1:8883`. Actual college-server deployment and physical STM32 + A7672S hardware integration are pending B9.

---

## 1. Prerequisites & Server Recommendations
- **Target OS**: Ubuntu 24.04 LTS (or Windows 11 + WSL 2 for local acceptance).
- **Software**: Docker Engine `29+`, Docker Compose `v2`/`v5+`, OpenSSL.
- **Recommended College Server Sizing (120 buses, 60-day retention)**:
  - CPU: `4` vCPUs (`>= 2` vCPUs minimum).
  - RAM: `4 GB`–`8 GB` (observed stack footprint `~214 MiB` idle, `~138–220 MiB` active).
  - Disk: `40 GB+` SSD (20.736M rows/60 days estimated `~7–8 GB` with indexes + `14` days of `pg_dump` backups).
- **DNS & Public IP**:
  - Static IPv4/college DNS hostname (e.g., `fleet.sjit.ac.in`) pointing to the server for HTTPS/WSS (`443`) and MQTT TLS (`8883`).
- **Firewall Ports**:
  - `443/tcp` (HTTPS + WSS via Nginx): **Allow** from campus/admin networks.
  - `80/tcp` (HTTP -> HTTPS redirect / ACME challenge): **Allow** if using Let's Encrypt.
  - `8883/tcp` (MQTT over TLS): **Allow** from cellular/bus IP ranges (or VPN).
  - `1883/tcp` (plaintext MQTT): **Blocked / Disabled** in `mosquitto_prod.conf`.
  - `5432/tcp` (PostgreSQL) & `8000/tcp` (Uvicorn): **Internal Docker network only** (never exposed).

---

## 2. Environment & Secret Provisioning
1. Copy `.env.prod.example` to `.env.prod` (never commit `.env.prod`):
   ```bash
   cp .env.prod.example .env.prod
   ```
2. Replace **all** placeholders in `.env.prod`:
   - `POSTGRES_PASSWORD`: strong random password.
   - `MQTT_PASSWORD` (`sjit_ingest`) and `MQTT_PUBLISHER_PASSWORD` (`sjit_sim` or remove simulator user in prod).
   - `JWT_SECRET_KEY`: `>= 32` random characters (`openssl rand -base64 48`).
   - `ALLOWED_ORIGINS`: exact HTTPS origin(s), e.g., `https://fleet.sjit.ac.in`.
   - `HTTPS_BIND=0.0.0.0` and `HTTPS_PORT=443` (server) or `127.0.0.1` / `8443` (local acceptance).
   - `MQTT_TLS_BIND=0.0.0.0` (server) or `127.0.0.1` (local acceptance).
   - Note: `backend` fails fast at startup in `ENVIRONMENT=production` if `JWT_SECRET_KEY` is missing, `AUTH_COOKIE_SECURE=false`, default dev passwords (`sjit_fleet_dev`, `sjit_mqtt_dev`) are present, or `*` is in `ALLOWED_ORIGINS`.

---

## 3. TLS Certificate Configuration
- **Local acceptance (Windows PowerShell 5.1)**:
  ```powershell
  .\mosquitto\certs\generate_dev_certs.ps1
  .\nginx\certs\generate_dev_https_certs.ps1
  ```
- **College server (Ubuntu)**:
  - Place CA-signed / Let's Encrypt `fullchain.pem` as `nginx/certs/server.crt` and `privkey.pem` as `nginx/certs/server.key`.
  - Place Mosquitto server cert/key/CA in `mosquitto/certs/` (`ca.crt`, `server.crt`, `server.key`) with SAN matching the server hostname/IP.

---

## 4. Startup Commands

### Windows PowerShell 5.1 (Local Production-Style Acceptance)
```powershell
docker compose -f compose.prod.yaml --env-file .env.prod config -q
docker compose -f compose.prod.yaml --env-file .env.prod up -d --build
docker compose -f compose.prod.yaml --env-file .env.prod exec -T backend alembic upgrade head
docker compose -f compose.prod.yaml --env-file .env.prod exec backend python -m app.db.provision_admin --username sjit_admin
```

### Ubuntu Server Deployment
```bash
docker compose -f compose.prod.yaml --env-file .env.prod config -q
docker compose -f compose.prod.yaml --env-file .env.prod up -d --build
docker compose -f compose.prod.yaml --env-file .env.prod exec -T backend alembic upgrade head
docker compose -f compose.prod.yaml --env-file .env.prod exec backend python -m app.db.provision_admin --username sjit_admin
```
> Note: `app.db.seed` intentionally refuses to run when `ENVIRONMENT=production`. Import real college bus/device metadata into `buses` and `devices` before enabling live hardware.

---

## 5. Rollback Procedure
1. Stop incoming traffic / bring down containers without deleting volumes:
   ```bash
   docker compose -f compose.prod.yaml --env-file .env.prod down
   ```
2. Check out the previous known-good Git tag (e.g., `v0.1.0-mvp` or previous release tag).
3. If a schema migration must be reverted, run `alembic downgrade <target_rev>` **only after** taking a `pg_dump -Fc` backup.
4. Rebuild and start: `docker compose -f compose.prod.yaml --env-file .env.prod up -d --build`.
