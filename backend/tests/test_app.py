from __future__ import annotations

from datetime import datetime
from pathlib import Path
import sys
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient
from pydantic import ValidationError
import pytest

_BACKEND_DIR = str(Path(__file__).resolve().parents[1])
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

from app.core.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402


def test_health_endpoint_ok_and_degraded_and_docs() -> None:
    app = create_app(Settings(_env_file=None, environment="test"))
    with patch("app.api.routes.check_db_health", new=AsyncMock(return_value=(True, "ok"))):
        with TestClient(app) as client:
            response = client.get("/api/health")
            assert response.status_code == 200
            body = response.json()
            assert body["status"] == "ok"
            assert body["service"] == "SJIT Smart Fleet Backend"
            assert body["environment"] == "test"
            assert body["server_time"].endswith("Z")
            datetime.fromisoformat(body["server_time"].replace("Z", "+00:00"))
            assert body["dependencies"] == {
                "database": "ok",
                "mqtt": "not_configured",
            }

            docs = client.get("/docs")
            assert docs.status_code == 200

    with patch(
        "app.api.routes.check_db_health",
        new=AsyncMock(return_value=(False, "unavailable")),
    ):
        with TestClient(app) as client:
            degraded = client.get("/api/health")
            assert degraded.status_code == 503
            body = degraded.json()
            assert body["status"] == "degraded"
            assert body["dependencies"] == {
                "database": "unavailable",
                "mqtt": "not_configured",
            }


def test_lifespan_startup_and_shutdown_logging(capsys: pytest.CaptureFixture[str]) -> None:
    app = create_app(Settings(_env_file=None, environment="test", log_level="INFO"))
    with TestClient(app):
        assert hasattr(app.state, "started_at")
        assert app.state.started_at.endswith("Z")

    captured = capsys.readouterr().out
    assert "logger=sjit.backend msg=startup" in captured
    assert "logger=sjit.backend msg=shutdown" in captured


def test_configuration_validation() -> None:
    cfg = Settings(
        _env_file=None,
        log_level="debug",  # type: ignore[arg-type]
        api_prefix="v1/",
        allowed_origins="http://localhost:5173, http://127.0.0.1:4173",  # type: ignore[arg-type]
    )
    assert cfg.log_level == "DEBUG"
    assert cfg.api_prefix == "/v1"
    assert cfg.allowed_origins == [
        "http://localhost:5173",
        "http://127.0.0.1:4173",
    ]

    cfg_json = Settings(
        _env_file=None,
        allowed_origins='["http://localhost:3000"]',  # type: ignore[arg-type]
    )
    assert cfg_json.allowed_origins == ["http://localhost:3000"]

    with pytest.raises(ValidationError):
        Settings(_env_file=None, api_port=0)

    with pytest.raises(ValidationError):
        Settings(_env_file=None, log_level="TRACE")  # type: ignore[arg-type]


def test_cors_configuration() -> None:
    app = create_app(
        Settings(
            _env_file=None,
            environment="test",
            allowed_origins=["http://localhost:5173"],
        )
    )
    with TestClient(app) as client:
        allowed_preflight = client.options(
            "/api/health",
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "GET",
            },
        )
        assert allowed_preflight.status_code == 200
        assert (
            allowed_preflight.headers.get("access-control-allow-origin")
            == "http://localhost:5173"
        )

        disallowed_get = client.get(
            "/api/health",
            headers={"Origin": "https://evil.example.com"},
        )
        assert disallowed_get.status_code in (200, 503)
        assert "access-control-allow-origin" not in disallowed_get.headers
