from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import sys
from unittest.mock import MagicMock

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import jwt
import psycopg
import pytest
from sqlalchemy import select
from starlette.websockets import WebSocketDisconnect

_BACKEND_DIR = str(Path(__file__).resolve().parents[1])
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

from app.core.config import Settings  # noqa: E402
from app.core.security import (  # noqa: E402
    LoginRateLimiter,
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
from app.db.seed import seed_dev_fleet  # noqa: E402
from app.db.session import create_db_engine, create_session_factory  # noqa: E402
from app.main import create_app  # noqa: E402
from app.models.fleet import AdminUser, LatestPosition, TelemetryHistory  # noqa: E402
from app.services.ingest import (  # noqa: E402
    RawMqttEnvelope,
    TelemetryIngestor,
    compute_payload_hash,
)
from app.services.mqtt_client import MqttTelemetryClient  # noqa: E402

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

TEST_DATABASE_URL = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql+psycopg://sjit_fleet:sjit_fleet_dev@postgres:5432/sjit_fleet_test",
)
ADMIN_DSN = os.environ.get(
    "TEST_ADMIN_DSN",
    "postgresql://sjit_fleet:sjit_fleet_dev@postgres:5432/sjit_fleet",
)


def _alembic_config(db_url: str) -> Config:
    cfg = Config(str(Path(_BACKEND_DIR) / "alembic.ini"))
    cfg.set_main_option("script_location", str(Path(_BACKEND_DIR) / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)
    return cfg


@pytest.fixture(scope="module")
def security_db() -> str:
    if os.environ.get("SKIP_DB_TESTS") == "1":
        pytest.skip("SKIP_DB_TESTS=1")
    try:
        with psycopg.connect(ADMIN_DSN, autocommit=True, connect_timeout=3) as conn:
            conn.execute("DROP DATABASE IF EXISTS sjit_fleet_test;")
            conn.execute("CREATE DATABASE sjit_fleet_test;")
    except Exception as exc:
        pytest.skip(f"PostgreSQL not reachable for security/reliability tests: {exc}")

    command.upgrade(_alembic_config(TEST_DATABASE_URL), "head")

    async def _seed() -> None:
        engine = create_db_engine(Settings(_env_file=None, database_url=TEST_DATABASE_URL))
        factory = create_session_factory(engine)
        try:
            async with factory() as session:
                await seed_dev_fleet(session, count=5)
                session.add(
                    AdminUser(
                        username="admin_test",
                        password_hash=hash_password("SjitTestPass#2026"),
                        is_active=True,
                        token_version=1,
                    )
                )
                await session.commit()
        finally:
            await engine.dispose()

    asyncio.run(_seed())
    return TEST_DATABASE_URL


def test_argon2id_and_jwt_lifecycle() -> None:
    pw_hash = hash_password("StrongPass#2026")
    assert pw_hash.startswith("$argon2id$")
    assert verify_password("StrongPass#2026", pw_hash) is True
    assert verify_password("WrongPass", pw_hash) is False

    settings = Settings(
        _env_file=None,
        jwt_secret_key="test-secret-key-at-least-32-bytes-long",
        jwt_expire_minutes=10,
    )
    user = AdminUser(
        id=1,
        username="admin",
        password_hash=pw_hash,
        is_active=True,
        token_version=3,
    )
    token, _ = create_access_token(user=user, settings=settings)
    decoded = decode_access_token(token, settings)
    assert decoded["sub"] == "1"
    assert decoded["username"] == "admin"
    assert decoded["tv"] == 3

    expired_token = jwt.encode(
        {
            "sub": "1",
            "username": "admin",
            "tv": 3,
            "iat": 1000,
            "exp": 1001,
        },
        settings.jwt_secret_key,
        algorithm="HS256",
    )
    with pytest.raises(jwt.ExpiredSignatureError):
        decode_access_token(expired_token, settings)


def test_login_rate_limiter() -> None:
    limiter = LoginRateLimiter(max_attempts=3, window_s=60)
    key = "127.0.0.1:admin"
    assert limiter.is_limited(key) is False
    limiter.record_failure(key)
    limiter.record_failure(key)
    assert limiter.is_limited(key) is False
    limiter.record_failure(key)
    assert limiter.is_limited(key) is True
    limiter.reset(key)
    assert limiter.is_limited(key) is False


def test_stale_generation_ack_guard() -> None:
    loop = asyncio.new_event_loop()
    try:
        settings = Settings(_env_file=None, environment="test")
        client = MqttTelemetryClient(
            settings=settings,
            loop=loop,
            on_message=lambda *args: None,
        )
        client._client = MagicMock()
        client._client.ack.return_value = 0
        client._connected = True
        client._generation = 2

        assert client.ack_message(mid=10, qos=1, generation=1) is False
        assert client.ack_skipped_stale == 1
        assert client.ack_sent == 0

        assert client.ack_message(mid=11, qos=1, generation=2) is True
        assert client.ack_sent == 1
        client._client.ack.assert_called_once_with(11, 1)
    finally:
        loop.close()


def test_manual_ack_on_commit_terminal_reject_and_db_failure(security_db: str) -> None:
    async def _run() -> None:
        engine = create_db_engine(Settings(_env_file=None, database_url=security_db))
        factory = create_session_factory(engine)
        acks: list[tuple[int, int, int]] = []
        ingestor = TelemetryIngestor(
            session_factory=factory,
            ack_callback=lambda mid, qos, gen: acks.append((mid, qos, gen)) or True,
        )

        # 1. Terminal invalid JSON -> acked & rejected
        await ingestor.process_envelope(
            RawMqttEnvelope(
                topic="sjit/fleet/BUS_001/telemetry",
                payload=b"{bad-json",
                received_at=datetime.now(timezone.utc),
                mid=101,
                qos=1,
                generation=1,
            )
        )
        assert (101, 1, 1) in acks
        assert ingestor.metrics.rejected_invalid == 1

        # 2. Valid commit -> acked & payload_hash stored
        payload_dict = {
            "schema_version": 1,
            "bus_id": "BUS_001",
            "device_id": "DEV_001",
            "sequence": 1,
            "latitude": 12.8794,
            "longitude": 80.2261,
            "speed_kmh": 30.0,
            "heading_deg": 90.0,
            "gps_valid": True,
            "fix_time": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        }
        raw_bytes = json.dumps(payload_dict).encode("utf-8")
        await ingestor.process_envelope(
            RawMqttEnvelope(
                topic="sjit/fleet/BUS_001/telemetry",
                payload=raw_bytes,
                received_at=datetime.now(timezone.utc),
                mid=102,
                qos=1,
                generation=1,
            )
        )
        assert (102, 1, 1) in acks
        assert ingestor.metrics.accepted == 1

        expected_hash = compute_payload_hash(
            device_id=payload_dict["device_id"],  # type: ignore[arg-type]
            sequence=payload_dict["sequence"],  # type: ignore[arg-type]
            fix_time=datetime.fromisoformat(
                str(payload_dict["fix_time"]).replace("Z", "+00:00")
            ),
            latitude=float(payload_dict["latitude"]),  # type: ignore[arg-type]
            longitude=float(payload_dict["longitude"]),  # type: ignore[arg-type]
            speed_kmh=float(payload_dict["speed_kmh"]),  # type: ignore[arg-type]
            heading_deg=float(payload_dict["heading_deg"]),  # type: ignore[arg-type]
            gps_valid=bool(payload_dict["gps_valid"]),
        )
        async with factory() as session:
            hist = (
                await session.scalars(
                    select(TelemetryHistory).where(TelemetryHistory.bus_id == "BUS_001")
                )
            ).first()
            latest = await session.get(LatestPosition, "BUS_001")
            assert hist is not None and hist.payload_hash == expected_hash
            assert latest is not None and latest.payload_hash == expected_hash

        # 3. Transient DB outage -> NOT acked, exception raised so broker can redeliver
        def broken_factory():  # type: ignore[no-untyped-def]
            raise RuntimeError("Simulated DB connection loss")

        failing_ingestor = TelemetryIngestor(
            session_factory=broken_factory,
            ack_callback=lambda mid, qos, gen: acks.append((mid, qos, gen)) or True,
        )
        with pytest.raises(RuntimeError):
            await failing_ingestor.process_envelope(
                RawMqttEnvelope(
                    topic="sjit/fleet/BUS_001/telemetry",
                    payload=raw_bytes,
                    received_at=datetime.now(timezone.utc),
                    mid=103,
                    qos=1,
                    generation=1,
                )
            )
        assert (103, 1, 1) not in acks

        await engine.dispose()

    asyncio.run(_run())


def test_auth_protection_login_logout_revocation_and_ws(security_db: str) -> None:
    app = create_app(
        Settings(
            _env_file=None,
            environment="test",
            database_url=security_db,
            require_auth=True,
            jwt_secret_key="test-auth-secret-key-at-least-32-bytes",
            login_rate_limit_attempts=3,
            login_rate_limit_window_s=60,
        ),
        enable_mqtt=False,
    )

    with TestClient(app) as client:
        # Public health endpoint works without auth
        assert client.get("/api/health").status_code == 200

        # Protected REST endpoints reject unauthenticated requests
        assert client.get("/api/auth/me").status_code == 401
        assert client.get("/api/buses").status_code == 401
        assert client.get("/api/buses/BUS_001").status_code == 401
        assert client.get("/api/positions/latest").status_code == 401

        # Unauthenticated WebSocket rejected
        with pytest.raises(WebSocketDisconnect):
            with client.websocket_connect("/ws/telemetry"):
                pass

        # Wrong password rejected & rate limited after 3 attempts
        for _ in range(3):
            bad = client.post(
                "/api/auth/login",
                json={"username": "admin_test", "password": "wrong"},
            )
            assert bad.status_code == 401
        limited = client.post(
            "/api/auth/login",
            json={"username": "admin_test", "password": "SjitTestPass#2026"},
        )
        assert limited.status_code == 429

        # Reset rate limiter for valid login test
        app.state.login_rate_limiter.reset("testclient:admin_test")
        ok = client.post(
            "/api/auth/login",
            json={"username": "admin_test", "password": "SjitTestPass#2026"},
        )
        assert ok.status_code == 200
        assert ok.json()["username"] == "admin_test"
        cookie_val = client.cookies.get("sjit_session")
        assert cookie_val

        # Authenticated REST & WS succeed
        assert client.get("/api/auth/me").status_code == 200
        assert client.get("/api/buses").status_code == 200
        assert client.get("/api/positions/latest").status_code == 200
        with client.websocket_connect("/ws/telemetry") as ws:
            assert app.state.ws_manager.client_count == 1
            app.state.ws_manager.broadcast_heartbeat()
            hb = ws.receive_json()
            assert hb["type"] == "heartbeat"

        # Untrusted Origin rejected on WebSocket & cookie-authenticated logout
        with pytest.raises(WebSocketDisconnect):
            with client.websocket_connect(
                "/ws/telemetry",
                headers={"Origin": "https://evil.example"},
            ):
                pass
        bad_logout = client.post(
            "/api/auth/logout",
            headers={"Origin": "https://evil.example"},
        )
        assert bad_logout.status_code == 403

        # Logout revokes session token_version
        logout_resp = client.post("/api/auth/logout")
        assert logout_resp.status_code == 200
        assert client.get("/api/buses").status_code == 401

        # Replaying old cookie after logout fails because token_version incremented
        replay = client.get(
            "/api/buses",
            headers={"Authorization": f"Bearer {cookie_val}"},
        )
        assert replay.status_code == 401


def test_production_settings_fail_fast_validation() -> None:
    from pydantic import ValidationError

    # Missing explicit JWT_SECRET_KEY in production fails
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            environment="production",
            auth_cookie_secure=True,
            database_url="postgresql+psycopg://u:strong_pw@postgres:5432/db",
            mqtt_password="strong_mqtt_pw",
            allowed_origins=["https://fleet.sjit.ac.in"],
        )

    # AUTH_COOKIE_SECURE=false fails in production
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            environment="production",
            jwt_secret_key="prod-secret-key-at-least-32-bytes-long",
            auth_cookie_secure=False,
            database_url="postgresql+psycopg://u:strong_pw@postgres:5432/db",
            mqtt_password="strong_mqtt_pw",
            allowed_origins=["https://fleet.sjit.ac.in"],
        )

    # Default dev DB/MQTT passwords fail in production
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            environment="production",
            jwt_secret_key="prod-secret-key-at-least-32-bytes-long",
            auth_cookie_secure=True,
            database_url="postgresql+psycopg://sjit_fleet:sjit_fleet_dev@postgres:5432/sjit_fleet",
            mqtt_password="strong_mqtt_pw",
            allowed_origins=["https://fleet.sjit.ac.in"],
        )

    # Wildcard '*' origin fails in production
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            environment="production",
            jwt_secret_key="prod-secret-key-at-least-32-bytes-long",
            auth_cookie_secure=True,
            database_url="postgresql+psycopg://u:strong_pw@postgres:5432/db",
            mqtt_password="strong_mqtt_pw",
            allowed_origins=["*"],
        )

    # Valid production config succeeds
    ok = Settings(
        _env_file=None,
        environment="production",
        jwt_secret_key="prod-secret-key-at-least-32-bytes-long",
        auth_cookie_secure=True,
        database_url="postgresql+psycopg://u:strong_pw@postgres:5432/db",
        mqtt_password="strong_mqtt_pw",
        allowed_origins=["https://fleet.sjit.ac.in"],
    )
    assert ok.environment == "production"


def test_active_websocket_revocation_on_logout_and_expiry(security_db: str) -> None:
    app = create_app(
        Settings(
            _env_file=None,
            environment="test",
            database_url=security_db,
            require_auth=True,
            jwt_secret_key="test-ws-revoke-secret-at-least-32-bytes",
        ),
        enable_mqtt=False,
    )

    with TestClient(app) as client:
        login_resp = client.post(
            "/api/auth/login",
            json={"username": "admin_test", "password": "SjitTestPass#2026"},
        )
        assert login_resp.status_code == 200

        with client.websocket_connect("/ws/telemetry") as ws:
            assert app.state.ws_manager.client_count == 1
            logout_resp = client.post("/api/auth/logout")
            assert logout_resp.status_code == 200
            with pytest.raises(WebSocketDisconnect) as exc_info:
                ws.receive_json()
            assert exc_info.value.code == 4401
        assert app.state.ws_manager.client_count == 0

        # Expiry disconnection check
        login_resp2 = client.post(
            "/api/auth/login",
            json={"username": "admin_test", "password": "SjitTestPass#2026"},
        )
        assert login_resp2.status_code == 200
        with client.websocket_connect("/ws/telemetry") as ws2:
            assert app.state.ws_manager.client_count == 1
            future_ts = datetime.now(timezone.utc).timestamp() + 999999
            closed = asyncio.run(app.state.ws_manager.disconnect_expired(now_ts=future_ts))
            assert closed == 1
            with pytest.raises(WebSocketDisconnect) as exc_info2:
                ws2.receive_json()
            assert exc_info2.value.code == 4401


def test_alembic_0002_downgrade_and_upgrade(security_db: str) -> None:
    cfg = _alembic_config(security_db)
    command.downgrade(cfg, "0001_initial_fleet_schema")
    command.upgrade(cfg, "head")

