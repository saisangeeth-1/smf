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
import psycopg
import pytest
from sqlalchemy import func, select, text

_BACKEND_DIR = str(Path(__file__).resolve().parents[1])
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

from app.core.config import Settings  # noqa: E402
from app.db.seed import seed_dev_fleet  # noqa: E402
from app.db.session import create_db_engine, create_session_factory  # noqa: E402
from app.main import create_app  # noqa: E402
from app.models.fleet import LatestPosition, TelemetryHistory  # noqa: E402
from app.services.ingest import RawMqttEnvelope, TelemetryIngestor  # noqa: E402
from app.services.mqtt_client import extract_bus_id_from_topic  # noqa: E402
from app.services.ws_manager import WsConnectionManager  # noqa: E402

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
def pipeline_db() -> str:
    if os.environ.get("SKIP_DB_TESTS") == "1":
        pytest.skip("SKIP_DB_TESTS=1")
    try:
        with psycopg.connect(ADMIN_DSN, autocommit=True, connect_timeout=3) as conn:
            conn.execute("DROP DATABASE IF EXISTS sjit_fleet_test;")
            conn.execute("CREATE DATABASE sjit_fleet_test;")
    except Exception as exc:
        pytest.skip(f"PostgreSQL not reachable for pipeline tests: {exc}")

    command.upgrade(_alembic_config(TEST_DATABASE_URL), "head")

    async def _seed() -> None:
        engine = create_db_engine(Settings(_env_file=None, database_url=TEST_DATABASE_URL))
        factory = create_session_factory(engine)
        try:
            async with factory() as session:
                await seed_dev_fleet(session, count=10)
        finally:
            await engine.dispose()

    asyncio.run(_seed())
    return TEST_DATABASE_URL


def test_mqtt_topic_extraction() -> None:
    assert extract_bus_id_from_topic("sjit/fleet/BUS_001/telemetry") == "BUS_001"
    assert extract_bus_id_from_topic("/sjit/fleet/BUS_012/telemetry/") == "BUS_012"
    assert extract_bus_id_from_topic("sjit/fleet/BUS_001/other") is None
    assert extract_bus_id_from_topic("other/BUS_001/telemetry") is None
    assert extract_bus_id_from_topic("sjit/fleet//telemetry") is None


def test_ingestion_validation_dedupe_ooo_and_gps_invalid(pipeline_db: str) -> None:
    async def _run() -> None:
        engine = create_db_engine(Settings(_env_file=None, database_url=pipeline_db))
        factory = create_session_factory(engine)
        committed: list[dict[str, object]] = []
        ingestor = TelemetryIngestor(
            session_factory=factory,
            max_queue_size=2,
            on_committed=committed.append,
        )

        base = datetime.now(timezone.utc)
        valid_payload = {
            "schema_version": 1,
            "bus_id": "BUS_001",
            "device_id": "DEV_001",
            "sequence": 10,
            "latitude": 12.9501,
            "longitude": 80.2401,
            "speed_kmh": 34.5,
            "heading_deg": 145.0,
            "gps_valid": True,
            "fix_time": base.isoformat(),
        }

        try:
            # 1. Valid reading -> accepted, persisted, and emitted
            res1 = await ingestor.process_envelope(
                RawMqttEnvelope(
                    topic="sjit/fleet/BUS_001/telemetry",
                    payload=json.dumps(valid_payload).encode(),
                    received_at=base,
                )
            )
            assert res1 is not None
            assert len(committed) == 1
            assert ingestor.metrics.accepted == 1

            # 2. Topic bus mismatch -> rejected
            await ingestor.process_envelope(
                RawMqttEnvelope(
                    topic="sjit/fleet/BUS_002/telemetry",
                    payload=json.dumps(valid_payload).encode(),
                    received_at=base + timedelta(seconds=1),
                )
            )
            assert ingestor.metrics.rejected_topic_mismatch == 1

            # 3. Unregistered / mismatched device -> rejected
            await ingestor.process_envelope(
                RawMqttEnvelope(
                    topic="sjit/fleet/BUS_001/telemetry",
                    payload=json.dumps({**valid_payload, "device_id": "DEV_999", "sequence": 11}).encode(),
                    received_at=base + timedelta(seconds=2),
                )
            )
            assert ingestor.metrics.rejected_unregistered == 1

            # 4. Duplicate (device_id + sequence) -> rejected
            await ingestor.process_envelope(
                RawMqttEnvelope(
                    topic="sjit/fleet/BUS_001/telemetry",
                    payload=json.dumps(valid_payload).encode(),
                    received_at=base + timedelta(seconds=3),
                )
            )
            assert ingestor.metrics.rejected_duplicate == 1

            # 5. Out-of-order fix_time -> rejected
            await ingestor.process_envelope(
                RawMqttEnvelope(
                    topic="sjit/fleet/BUS_001/telemetry",
                    payload=json.dumps(
                        {
                            **valid_payload,
                            "sequence": 12,
                            "fix_time": (base - timedelta(seconds=20)).isoformat(),
                        }
                    ).encode(),
                    received_at=base + timedelta(seconds=4),
                )
            )
            assert ingestor.metrics.rejected_out_of_order == 1

            # 6. gps_valid=False -> preserves last valid coordinates in latest_positions
            await ingestor.process_envelope(
                RawMqttEnvelope(
                    topic="sjit/fleet/BUS_001/telemetry",
                    payload=json.dumps(
                        {
                            **valid_payload,
                            "sequence": 13,
                            "latitude": 13.5,
                            "longitude": 80.9,
                            "gps_valid": False,
                            "fix_time": base.isoformat(),
                        }
                    ).encode(),
                    received_at=base + timedelta(seconds=5),
                )
            )
            assert ingestor.metrics.gps_invalid == 1
            assert ingestor.metrics.accepted == 2

            async with factory() as session:
                lp = await session.scalar(
                    select(LatestPosition).where(LatestPosition.bus_id == "BUS_001")
                )
                assert lp is not None
                assert lp.gps_valid is False
                assert lp.latitude == 12.9501
                assert lp.longitude == 80.2401
                wkt = await session.scalar(
                    text("SELECT ST_AsText(location::geometry) FROM latest_positions WHERE bus_id = 'BUS_001'")
                )
                assert wkt == "POINT(80.2401 12.9501)"
                th_count = await session.scalar(select(func.count()).select_from(TelemetryHistory))
                assert th_count == 2

            # Hold the GPS epoch through successive loss heartbeats, then replay
            # the first heartbeat and verify it cannot extend the device contact.
            loss_fix = base
            heartbeat = {
                **valid_payload,
                "sequence": 14,
                "gps_valid": False,
                "speed_kmh": 0,
                "fix_time": loss_fix.isoformat(),
            }

            async def receive(payload: dict, elapsed: int):
                return await ingestor.process_envelope(
                    RawMqttEnvelope(
                        topic="sjit/fleet/BUS_001/telemetry",
                        payload=json.dumps(payload).encode(),
                        received_at=base + timedelta(seconds=elapsed),
                    )
                )

            assert await receive(heartbeat, 10) is not None
            assert await receive({**heartbeat, "sequence": 15}, 15) is not None
            assert await receive(heartbeat, 20) is None
            assert ingestor.metrics.rejected_duplicate == 2

            async with factory() as session:
                lp = await session.get(LatestPosition, "BUS_001")
                assert lp is not None
                assert lp.sequence == 15
                assert lp.fix_time == loss_fix
                assert lp.received_at == base + timedelta(seconds=15)
                assert lp.gps_valid is False
                assert lp.speed_kmh == 0
                assert (lp.latitude, lp.longitude) == (12.9501, 80.2401)

            # A fresh fix after reboot can carry a lower sequence. An older
            # fix still cannot replace the current state.
            rebooted = {
                **valid_payload,
                "sequence": 1,
                "fix_time": (base - timedelta(seconds=30)).isoformat(),
            }
            assert await receive(rebooted, 25) is None
            rebooted["fix_time"] = (base + timedelta(seconds=25)).isoformat()
            assert await receive(rebooted, 25) is not None

            # 7. Bounded queue overflow drops safely
            assert ingestor.enqueue("sjit/fleet/BUS_001/telemetry", b"{}", base) is True
            assert ingestor.enqueue("sjit/fleet/BUS_001/telemetry", b"{}", base) is True
            assert ingestor.enqueue("sjit/fleet/BUS_001/telemetry", b"{}", base) is False
            assert ingestor.metrics.queue_dropped == 1
        finally:
            await engine.dispose()

    asyncio.run(_run())


def test_rest_api_and_websocket_pipeline(pipeline_db: str) -> None:
    app = create_app(
        Settings(
            _env_file=None,
            environment="test",
            database_url=pipeline_db,
            require_auth=False,
        ),
        enable_mqtt=False,
    )

    with TestClient(app) as client:
        # REST /api/buses & /api/buses/{id}
        buses_resp = client.get("/api/buses")
        assert buses_resp.status_code == 200
        buses = buses_resp.json()
        assert len(buses) == 10
        assert buses[0]["bus_id"] == "BUS_001"
        assert buses[0]["device_id"] == "DEV_001"

        one_resp = client.get("/api/buses/BUS_001")
        assert one_resp.status_code == 200
        assert client.get("/api/buses/BUS_999").status_code == 404

        # REST /api/positions/latest returns only reported buses (no fabrication)
        latest_resp = client.get("/api/positions/latest")
        assert latest_resp.status_code == 200
        latest = latest_resp.json()
        assert len(latest["positions"]) == 1
        assert latest["positions"][0]["schema_version"] == 1
        assert latest["positions"][0]["bus_id"] == "BUS_001"

        # Health reports degraded (503) when MQTT client is disconnected
        fake_mqtt = MagicMock()
        fake_mqtt.is_connected = False
        fake_mqtt.ack_sent = 0
        fake_mqtt.ack_skipped_stale = 0
        app.state.mqtt_client = fake_mqtt
        assert client.get("/api/health").status_code == 503
        assert client.get("/api/health").json()["dependencies"]["mqtt"] == "disconnected"

        fake_mqtt.is_connected = True
        assert client.get("/api/health").status_code == 200
        assert client.get("/api/health").json()["dependencies"]["mqtt"] == "ok"

        # WebSocket multi-client broadcast & cleanup
        with client.websocket_connect("/ws/telemetry") as ws1:
            with client.websocket_connect("/ws/telemetry") as ws2:
                assert app.state.ws_manager.client_count == 2
                app.state.ws_manager.broadcast_position(latest["positions"][0])
                m1 = ws1.receive_json()
                m2 = ws2.receive_json()
                assert m1["type"] == "position"
                assert m2["type"] == "position"
                assert m1["data"]["bus_id"] == "BUS_001"
        assert app.state.ws_manager.client_count == 0

    # Bounded per-client queue drops oldest without raising
    ws_mgr = WsConnectionManager(max_queue_size=2)
    fake_ws = object()
    q = ws_mgr.register(fake_ws)  # type: ignore[arg-type]
    ws_mgr.broadcast({"seq": 1})
    ws_mgr.broadcast({"seq": 2})
    ws_mgr.broadcast({"seq": 3})
    assert q.qsize() == 2
    assert q.get_nowait()["seq"] == 2
    assert ws_mgr.dropped_frames == 1
