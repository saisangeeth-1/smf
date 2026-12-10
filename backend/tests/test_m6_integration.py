from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient
import jwt
import pytest
from pydantic import ValidationError
from starlette.websockets import WebSocketDisconnect

_BACKEND_DIR = str(Path(__file__).resolve().parents[1])
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

from app.core.config import Settings  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.main import create_app  # noqa: E402
from app.services.ingest import TelemetryInboundSchema  # noqa: E402


def _base_payload(**overrides: object) -> dict:
    data = {
        "schema_version": 1,
        "bus_id": "BUS_001",
        "device_id": "DEV_001",
        "sequence": 1,
        "latitude": 13.0827,
        "longitude": 80.2707,
        "speed_kmh": 32.5,
        "heading_deg": 167.0,
        "gps_valid": True,
        "fix_time": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "satellites": 8,
        "hdop": 1.15,
    }
    data.update(overrides)
    return data


def test_firmware_telemetry_schema_compatibility() -> None:
    parsed = TelemetryInboundSchema.model_validate(_base_payload())
    assert parsed.bus_id == "BUS_001"
    assert parsed.satellites == 8
    assert parsed.hdop == 1.15

    # GPS-loss heartbeat (gps_valid=False with last-known coordinates) must validate
    gps_loss = TelemetryInboundSchema.model_validate(
        _base_payload(gps_valid=False, speed_kmh=0.0)
    )
    assert gps_loss.gps_valid is False

    with pytest.raises(ValidationError):
        TelemetryInboundSchema.model_validate(_base_payload(latitude=0.0, longitude=0.0))

    with pytest.raises(ValidationError):
        TelemetryInboundSchema.model_validate(_base_payload(speed_kmh=205.0))

    with pytest.raises(ValidationError):
        TelemetryInboundSchema.model_validate(_base_payload(heading_deg=361.0))

    future_ts = (datetime.now(timezone.utc) + timedelta(minutes=10)).isoformat()
    with pytest.raises(ValidationError):
        TelemetryInboundSchema.model_validate(_base_payload(fix_time=future_ts))


def test_mobile_bearer_login_vs_web_cookie_login() -> None:
    pw_hash = hash_password("StrongPass123!")
    fake_user = SimpleNamespace(
        id=1,
        username="sjit_admin",
        password_hash=pw_hash,
        is_active=True,
        token_version=1,
        last_login_at=None,
    )

    class _ExecResult:
        def scalar_one_or_none(self) -> object:
            return fake_user

    mock_session = AsyncMock()
    mock_session.execute = AsyncMock(return_value=_ExecResult())
    mock_session.commit = AsyncMock()

    mock_ctx = MagicMock()
    mock_ctx.__aenter__ = AsyncMock(return_value=mock_session)
    mock_ctx.__aexit__ = AsyncMock(return_value=None)

    app = create_app(
        Settings(
            _env_file=None,
            environment="test",
            require_auth=True,
            jwt_secret_key="test-secret-key-for-m6-integration",
        )
    )

    with patch("app.api.routes.check_db_health", new=AsyncMock(return_value=(True, "ok"))):
        with TestClient(app) as client:
            app.state.db_session_factory = MagicMock(return_value=mock_ctx)

            # 1. Web login (no X-Auth-Mode header) must NOT expose access_token in JSON
            web_resp = client.post(
                "/api/auth/login",
                json={"username": "sjit_admin", "password": "StrongPass123!"},
            )
            assert web_resp.status_code == 200
            assert web_resp.json()["access_token"] is None
            assert "sjit_session=" in web_resp.headers.get("set-cookie", "")

            # 2. Native mobile login (X-Auth-Mode: bearer) returns access_token in JSON
            client.cookies.clear()
            mob_resp = client.post(
                "/api/auth/login",
                headers={"X-Auth-Mode": "bearer"},
                json={"username": "sjit_admin", "password": "StrongPass123!"},
            )
            assert mob_resp.status_code == 200
            token = mob_resp.json()["access_token"]
            assert isinstance(token, str) and len(token) > 20

            # 3. Bearer token authenticates /api/auth/me and /ws/telemetry
            client.cookies.clear()
            me_resp = client.get(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {token}"},
            )
            assert me_resp.status_code == 200
            assert me_resp.json()["username"] == "sjit_admin"

            with client.websocket_connect(
                "/ws/telemetry",
                headers={"Authorization": f"Bearer {token}"},
            ) as ws:
                assert ws is not None

            # 4. Expired bearer token must be rejected
            expired_token = jwt.encode(
                {
                    "sub": "1",
                    "username": "sjit_admin",
                    "tv": 1,
                    "iat": int((datetime.now(timezone.utc) - timedelta(hours=2)).timestamp()),
                    "exp": int((datetime.now(timezone.utc) - timedelta(hours=1)).timestamp()),
                },
                "test-secret-key-for-m6-integration",
                algorithm="HS256",
            )
            expired_resp = client.get(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {expired_token}"},
            )
            assert expired_resp.status_code == 401

            # 5. Logout increments token_version, revoking the bearer token
            logout_resp = client.post(
                "/api/auth/logout",
                headers={"Authorization": f"Bearer {token}"},
            )
            assert logout_resp.status_code == 200
            assert fake_user.token_version == 2

            revoked_resp = client.get(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {token}"},
            )
            assert revoked_resp.status_code == 401

            with pytest.raises(WebSocketDisconnect):
                with client.websocket_connect(
                    "/ws/telemetry",
                    headers={"Authorization": f"Bearer {token}"},
                ):
                    pass
