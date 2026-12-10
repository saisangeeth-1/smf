# SJIT Smart Fleet Management — Production Readiness Checklist (B8)

- [ ] `.env.prod` created outside Git with unique strong `POSTGRES_PASSWORD`, `MQTT_PASSWORD`, `JWT_SECRET_KEY` (>= 32 chars), and explicit `ALLOWED_ORIGINS` (no `*`).
- [ ] `ENVIRONMENT=production`, `REQUIRE_AUTH=true`, `AUTH_COOKIE_SECURE=true`, `MQTT_TLS_ENABLED=true`.
- [ ] Trusted HTTPS certificates installed in `nginx/certs/` (`server.crt`, `server.key`).
- [ ] MQTT TLS certificates installed in `mosquitto/certs/` (`ca.crt`, `server.crt`, `server.key`) and per-bus credentials provisioned with `mosquitto/config/acl`.
- [ ] Plaintext port `1883` disabled (`mosquitto_prod.conf` binds `8883` only); PostgreSQL `5432` and backend `8000` internal-only.
- [ ] `docker compose -f compose.prod.yaml --env-file .env.prod up -d --build` healthy across all 4 containers.
- [ ] `alembic upgrade head` applied (`0002_payload_hash_admin`).
- [ ] Real `buses` and `devices` populated (no dev seed data in production).
- [ ] Administrator account provisioned via `python -m app.db.provision_admin`.
- [ ] Daily cron/Task Scheduler configured for `ops/db_maintenance.sh` (or `.ps1`) and `ops/backup_db.sh` (or `.ps1`).
- [ ] Off-server backup copy verified and `pg_restore` tested on a disposable database.
- [ ] Physical STM32 + SIMCom A7672S TLS cipher/CA compatibility verified (B9).
