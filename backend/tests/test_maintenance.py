from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import sys

from alembic import command
from alembic.config import Config
import psycopg
import pytest
from sqlalchemy import func, insert, select

_BACKEND_DIR = str(Path(__file__).resolve().parents[1])
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

from app.core.config import Settings  # noqa: E402
from app.db.maintenance import (  # noqa: E402
    ensure_partitions,
    list_telemetry_partitions,
    partition_name_for_date,
    prune_expired_partitions,
)
from app.db.seed import seed_dev_fleet  # noqa: E402
from app.db.session import create_db_engine, create_session_factory  # noqa: E402
from app.models.fleet import (  # noqa: E402
    Bus,
    Device,
    LatestPosition,
    TelemetryHistory,
    make_point_wkt,
)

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
def maintenance_db() -> str:
    if os.environ.get("SKIP_DB_TESTS") == "1":
        pytest.skip("SKIP_DB_TESTS=1")
    try:
        with psycopg.connect(ADMIN_DSN, autocommit=True, connect_timeout=3) as conn:
            conn.execute("DROP DATABASE IF EXISTS sjit_fleet_test;")
            conn.execute("CREATE DATABASE sjit_fleet_test;")
    except Exception as exc:
        pytest.skip(f"PostgreSQL not reachable for maintenance tests: {exc}")

    command.upgrade(_alembic_config(TEST_DATABASE_URL), "head")

    async def _seed() -> None:
        engine = create_db_engine(Settings(_env_file=None, database_url=TEST_DATABASE_URL))
        factory = create_session_factory(engine)
        try:
            async with factory() as session:
                await seed_dev_fleet(session, count=5)
        finally:
            await engine.dispose()

    asyncio.run(_seed())
    return TEST_DATABASE_URL


def test_partition_creation_default_migration_and_60_day_retention(
    maintenance_db: str,
) -> None:
    async def _run() -> None:
        engine = create_db_engine(Settings(_env_file=None, database_url=maintenance_db))
        factory = create_session_factory(engine)
        now_utc = datetime(2026, 12, 10, 12, 0, 0, tzinfo=timezone.utc)
        old_day = (now_utc - timedelta(days=61)).date()
        keep_day = (now_utc - timedelta(days=59)).date()
        ancient_ts = datetime(2020, 1, 1, 0, 0, 0, tzinfo=timezone.utc)

        try:
            async with factory() as session:
                # 1. Insert rows into default partition BEFORE creating child partitions
                old_ts = datetime(old_day.year, old_day.month, old_day.day, 10, 0, tzinfo=timezone.utc)
                keep_ts = datetime(keep_day.year, keep_day.month, keep_day.day, 10, 0, tzinfo=timezone.utc)
                point = make_point_wkt(80.2257, 12.9012)

                for seq, ts in enumerate([old_ts, keep_ts, ancient_ts], start=1):
                    await session.execute(
                        insert(TelemetryHistory).values(
                            schema_version=1,
                            bus_id="BUS_001",
                            device_id="DEV_001",
                            sequence=seq,
                            latitude=12.9012,
                            longitude=80.2257,
                            speed_kmh=30.0,
                            heading_deg=90.0,
                            gps_valid=True,
                            fix_time=ts,
                            received_at=now_utc,
                            location=point,
                        )
                    )

                session.add(
                    LatestPosition(
                        bus_id="BUS_001",
                        device_id="DEV_001",
                        schema_version=1,
                        sequence=2,
                        latitude=12.9012,
                        longitude=80.2257,
                        speed_kmh=30.0,
                        heading_deg=90.0,
                        gps_valid=True,
                        fix_time=keep_ts,
                        received_at=now_utc,
                    )
                )
                await session.commit()

            # 2. Ensure partitions for old_day and keep_day -> safely migrates default rows
            async with factory() as session:
                res_old = await ensure_partitions(
                    session, start_date=old_day, days_ahead=0, days_back=0
                )
                assert res_old.created == [partition_name_for_date(old_day)]
                assert res_old.migrated_from_default == 1

                res_keep = await ensure_partitions(
                    session, start_date=keep_day, days_ahead=0, days_back=0
                )
                assert res_keep.created == [partition_name_for_date(keep_day)]
                assert res_keep.migrated_from_default == 1

                # Repeated ensure_partitions is idempotent
                res_repeat = await ensure_partitions(
                    session, start_date=keep_day, days_ahead=0, days_back=0
                )
                assert res_repeat.created == []
                assert res_repeat.migrated_from_default == 0

                # All 3 rows still exist (including ancient_ts in default)
                total_th = await session.scalar(
                    select(func.count()).select_from(TelemetryHistory)
                )
                assert total_th == 3

            # 3. Dry-run retention prune (default) -> identifies old_day, drops nothing
            async with factory() as session:
                dry_res = await prune_expired_partitions(
                    session, retention_days=60, now_utc=now_utc, dry_run=True
                )
                assert dry_res.dry_run is True
                assert dry_res.eligible_partitions == [partition_name_for_date(old_day)]
                assert dry_res.dropped_partitions == []
                assert dry_res.default_partition_expired_rows == 1

                parts_after_dry = await list_telemetry_partitions(session)
                assert partition_name_for_date(old_day) in parts_after_dry

            # 4. Explicit execute retention prune -> drops old_day, preserves keep_day,
            #    default partition, buses, devices, and latest_positions
            async with factory() as session:
                exec_res = await prune_expired_partitions(
                    session, retention_days=60, now_utc=now_utc, dry_run=False
                )
                assert exec_res.dry_run is False
                assert exec_res.dropped_partitions == [partition_name_for_date(old_day)]

                parts_after_exec = await list_telemetry_partitions(session)
                assert partition_name_for_date(old_day) not in parts_after_exec
                assert partition_name_for_date(keep_day) in parts_after_exec
                assert "telemetry_history_default" in parts_after_exec

                assert await session.scalar(select(func.count()).select_from(Bus)) == 5
                assert await session.scalar(select(func.count()).select_from(Device)) == 5
                assert (
                    await session.scalar(select(func.count()).select_from(LatestPosition))
                    == 1
                )
        finally:
            await engine.dispose()

    asyncio.run(_run())
