from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import os
from pathlib import Path
import sys

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import psycopg
import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError

_BACKEND_DIR = str(Path(__file__).resolve().parents[1])
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

from app.core.config import Settings  # noqa: E402
from app.db.seed import seed_dev_fleet  # noqa: E402
from app.db.session import (  # noqa: E402
    create_db_engine,
    create_session_factory,
    get_db_session,
)
from app.main import create_app  # noqa: E402
from app.models.fleet import Bus, Device, LatestPosition, TelemetryHistory  # noqa: E402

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


def _ensure_disposable_test_db() -> None:
    try:
        with psycopg.connect(ADMIN_DSN, autocommit=True, connect_timeout=3) as conn:
            conn.execute("DROP DATABASE IF EXISTS sjit_fleet_test;")
            conn.execute("CREATE DATABASE sjit_fleet_test;")
    except Exception as exc:
        pytest.skip(f"Disposable PostgreSQL test server not reachable: {exc}")


@pytest.fixture(scope="module")
def migrated_test_db() -> str:
    if os.environ.get("SKIP_DB_TESTS") == "1":
        pytest.skip("SKIP_DB_TESTS=1")

    _ensure_disposable_test_db()
    cfg = _alembic_config(TEST_DATABASE_URL)
    command.upgrade(cfg, "head")
    # Verify downgrade and clean re-upgrade on disposable test database
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    # Repeated upgrade must be idempotent
    command.upgrade(cfg, "head")
    return TEST_DATABASE_URL


def test_postgis_migration_and_constraints(migrated_test_db: str) -> None:
    async def _run() -> None:
        settings = Settings(_env_file=None, database_url=migrated_test_db)
        engine = create_db_engine(settings)
        session_factory = create_session_factory(engine)
        try:
            async with engine.connect() as conn:
                version = await conn.scalar(text("SELECT PostGIS_Version()"))
                assert version is not None

            # Create Bus + Device
            async with session_factory() as session:
                bus = Bus(
                    bus_id="BUS_T01",
                    registration="TN-09-TEST-0001",
                    route_name="Test Route",
                    display_name="Test Bus 01",
                    is_active=True,
                    is_dev_seed=False,
                )
                dev = Device(
                    device_id="DEV_T01",
                    bus_id="BUS_T01",
                    is_active=True,
                    is_dev_seed=False,
                )
                session.add_all([bus, dev])
                await session.commit()

            # Unique bus_id / registration / device_id enforced
            async with session_factory() as session:
                session.add(
                    Bus(
                        bus_id="BUS_T02",
                        registration="TN-09-TEST-0001",
                        route_name="Dup Reg",
                        display_name="Dup Reg",
                    )
                )
                with pytest.raises(IntegrityError):
                    await session.commit()
                await session.rollback()

            # Foreign key integrity enforced
            async with session_factory() as session:
                session.add(Device(device_id="DEV_ORPHAN", bus_id="NO_SUCH_BUS"))
                with pytest.raises(IntegrityError):
                    await session.commit()
                await session.rollback()

            # Coordinate range & null-island CHECK constraints enforced
            now_utc = datetime(2026, 12, 10, 0, 15, 0, tzinfo=timezone.utc)
            for bad_lat, bad_lon in [(91.0, 80.2), (12.9, 181.0), (0.0, 0.0)]:
                async with session_factory() as session:
                    session.add(
                        TelemetryHistory(
                            schema_version=1,
                            bus_id="BUS_T01",
                            device_id="DEV_T01",
                            sequence=1,
                            latitude=bad_lat,
                            longitude=bad_lon,
                            speed_kmh=30.0,
                            heading_deg=90.0,
                            gps_valid=True,
                            fix_time=now_utc,
                            received_at=now_utc,
                        )
                    )
                    with pytest.raises(IntegrityError):
                        await session.commit()
                    await session.rollback()

            # Valid telemetry + PostGIS geography consistency + UTC preservation
            async with session_factory() as session:
                th = TelemetryHistory(
                    schema_version=1,
                    bus_id="BUS_T01",
                    device_id="DEV_T01",
                    sequence=1,
                    latitude=12.9012,
                    longitude=80.2279,
                    speed_kmh=35.5,
                    heading_deg=180.0,
                    gps_valid=True,
                    fix_time=now_utc,
                    received_at=now_utc,
                )
                lp = LatestPosition(
                    bus_id="BUS_T01",
                    device_id="DEV_T01",
                    schema_version=1,
                    sequence=1,
                    latitude=12.9012,
                    longitude=80.2279,
                    speed_kmh=35.5,
                    heading_deg=180.0,
                    gps_valid=True,
                    fix_time=now_utc,
                    received_at=now_utc,
                )
                session.add_all([th, lp])
                await session.commit()

                wkt = await session.scalar(
                    text("SELECT ST_AsText(location::geometry) FROM latest_positions WHERE bus_id = 'BUS_T01'")
                )
                assert wkt == "POINT(80.2279 12.9012)"
                stored_fix = await session.scalar(
                    select(LatestPosition.fix_time).where(LatestPosition.bus_id == "BUS_T01")
                )
                assert stored_fix is not None
                assert stored_fix.tzinfo is not None

            # One latest_positions record per bus
            async with session_factory() as session:
                session.add(
                    LatestPosition(
                        bus_id="BUS_T01",
                        device_id="DEV_T01",
                        schema_version=1,
                        sequence=2,
                        latitude=12.91,
                        longitude=80.23,
                        speed_kmh=40.0,
                        heading_deg=90.0,
                        gps_valid=True,
                        fix_time=now_utc,
                        received_at=now_utc,
                    )
                )
                with pytest.raises(IntegrityError):
                    await session.commit()
                await session.rollback()

            # Transaction rollback via get_db_session
            gen = get_db_session(session_factory)
            session = await gen.__anext__()
            session.add(
                Bus(
                    bus_id="BUS_ROLLBACK",
                    registration="TN-09-RB-0001",
                    route_name="Rollback",
                    display_name="Rollback",
                )
            )
            with pytest.raises(RuntimeError):
                await gen.athrow(RuntimeError("boom"))

            async with session_factory() as verify_session:
                exists = await verify_session.scalar(
                    select(Bus).where(Bus.bus_id == "BUS_ROLLBACK")
                )
                assert exists is None
        finally:
            await engine.dispose()

    asyncio.run(_run())


def test_seed_idempotency_and_live_health(migrated_test_db: str) -> None:
    async def _run_seed() -> None:
        settings = Settings(_env_file=None, database_url=migrated_test_db)
        engine = create_db_engine(settings)
        session_factory = create_session_factory(engine)
        try:
            async with session_factory() as session:
                res1 = await seed_dev_fleet(session)
                assert res1.buses_inserted == 120
                assert res1.devices_inserted == 120

                res2 = await seed_dev_fleet(session)
                assert res2.buses_inserted == 0
                assert res2.devices_inserted == 0

                th_count = await session.scalar(
                    select(func.count()).select_from(TelemetryHistory)
                )
                lp_count = await session.scalar(
                    select(func.count()).select_from(LatestPosition)
                )
                # Only BUS_T01 from earlier test exists in telemetry/latest_positions
                assert th_count == 1
                assert lp_count == 1
        finally:
            await engine.dispose()

    asyncio.run(_run_seed())

    # Health endpoint with reachable DB -> 200 OK
    live_app = create_app(
        Settings(_env_file=None, environment="test", database_url=migrated_test_db)
    )
    with TestClient(live_app) as client:
        ok_resp = client.get("/api/health")
        assert ok_resp.status_code == 200
        assert ok_resp.json()["dependencies"]["database"] == "ok"
        assert ok_resp.json()["dependencies"]["mqtt"] == "not_configured"

    # Health endpoint with unreachable DB -> 503 Degraded
    bad_app = create_app(
        Settings(
            _env_file=None,
            environment="test",
            database_url="postgresql+psycopg://bad:bad@127.0.0.1:59999/nope",
        )
    )
    with TestClient(bad_app) as client:
        fail_resp = client.get("/api/health")
        assert fail_resp.status_code == 503
        assert fail_resp.json()["status"] == "degraded"
        assert fail_resp.json()["dependencies"]["database"] == "unavailable"
