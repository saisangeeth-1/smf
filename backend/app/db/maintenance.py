from __future__ import annotations

import argparse
import asyncio
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
import re
import sys

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.session import create_db_engine, create_session_factory

DAILY_PARTITION_RE = re.compile(r"^telemetry_history_(\d{4})_(\d{2})_(\d{2})$")


@dataclass(frozen=True)
class PartitionEnsureResult:
    created: list[str]
    existing: list[str]
    migrated_from_default: int


@dataclass(frozen=True)
class RetentionPruneResult:
    cutoff_date: date
    dry_run: bool
    eligible_partitions: list[str]
    dropped_partitions: list[str]
    default_partition_expired_rows: int


def partition_name_for_date(day: date) -> str:
    return f"telemetry_history_{day.strftime('%Y_%m_%d')}"


def parse_partition_date(name: str) -> date | None:
    match = DAILY_PARTITION_RE.match(name)
    if not match:
        return None
    year, month, day = (int(match.group(1)), int(match.group(2)), int(match.group(3)))
    return date(year, month, day)


async def list_telemetry_partitions(session: AsyncSession) -> list[str]:
    rows = (
        await session.execute(
            text(
                """
                SELECT child.relname
                FROM pg_inherits
                JOIN pg_class parent ON pg_inherits.inhparent = parent.oid
                JOIN pg_class child ON pg_inherits.inhrelid = child.oid
                WHERE parent.relname = 'telemetry_history'
                ORDER BY child.relname ASC
                """
            )
        )
    ).scalars().all()
    return list(rows)


async def ensure_daily_partition(
    session: AsyncSession,
    day: date,
) -> tuple[bool, int]:
    """
    Idempotently create a daily UTC range partition `telemetry_history_YYYY_MM_DD`
    after safely moving any overlapping rows out of `telemetry_history_default`.
    Returns `(created, migrated_row_count)`.
    """
    part_name = partition_name_for_date(day)
    exists = await session.scalar(
        text(
            """
            SELECT 1
            FROM pg_inherits
            JOIN pg_class parent ON pg_inherits.inhparent = parent.oid
            JOIN pg_class child ON pg_inherits.inhrelid = child.oid
            WHERE parent.relname = 'telemetry_history'
              AND child.relname = :part_name
            """
        ),
        {"part_name": part_name},
    )
    if exists:
        return False, 0

    start_utc = datetime(day.year, day.month, day.day, tzinfo=timezone.utc)
    end_utc = start_utc + timedelta(days=1)

    # Lock parent in SHARE UPDATE EXCLUSIVE so concurrent reads/writes don't race
    # with default-partition row movement.
    await session.execute(
        text("LOCK TABLE telemetry_history IN SHARE UPDATE EXCLUSIVE MODE")
    )

    overlap_count = int(
        (
            await session.scalar(
                text(
                    """
                    SELECT count(*)
                    FROM telemetry_history_default
                    WHERE fix_time >= :start_utc AND fix_time < :end_utc
                    """
                ),
                {"start_utc": start_utc, "end_utc": end_utc},
            )
        )
        or 0
    )

    migrated = 0
    if overlap_count > 0:
        await session.execute(
            text("DROP TABLE IF EXISTS _tmp_telemetry_partition_move")
        )
        await session.execute(
            text(
                """
                CREATE TEMP TABLE _tmp_telemetry_partition_move
                ON COMMIT DROP AS
                WITH moved AS (
                    DELETE FROM telemetry_history_default
                    WHERE fix_time >= :start_utc AND fix_time < :end_utc
                    RETURNING *
                )
                SELECT * FROM moved
                """
            ),
            {"start_utc": start_utc, "end_utc": end_utc},
        )
        migrated = overlap_count

    start_lit = start_utc.strftime("%Y-%m-%d %H:%M:%S+00")
    end_lit = end_utc.strftime("%Y-%m-%d %H:%M:%S+00")
    await session.execute(
        text(
            f"""
            CREATE TABLE {part_name}
            PARTITION OF telemetry_history
            FOR VALUES FROM ('{start_lit}') TO ('{end_lit}')
            """
        )
    )

    if migrated > 0:
        await session.execute(
            text(
                """
                INSERT INTO telemetry_history (
                    id, fix_time, received_at, schema_version,
                    bus_id, device_id, sequence,
                    latitude, longitude, speed_kmh, heading_deg,
                    gps_valid, location
                )
                SELECT
                    id, fix_time, received_at, schema_version,
                    bus_id, device_id, sequence,
                    latitude, longitude, speed_kmh, heading_deg,
                    gps_valid, location
                FROM _tmp_telemetry_partition_move
                """
            )
        )

    return True, migrated


async def ensure_partitions(
    session: AsyncSession,
    start_date: date | None = None,
    days_ahead: int = 7,
    days_back: int = 1,
) -> PartitionEnsureResult:
    """Create daily partitions from `start_date - days_back` through `+days_ahead`."""
    anchor = start_date or datetime.now(timezone.utc).date()
    created: list[str] = []
    existing: list[str] = []
    total_migrated = 0

    for offset in range(-days_back, days_ahead + 1):
        day = anchor + timedelta(days=offset)
        part_name = partition_name_for_date(day)
        was_created, migrated = await ensure_daily_partition(session, day)
        if was_created:
            created.append(part_name)
            total_migrated += migrated
        else:
            existing.append(part_name)

    await session.commit()
    return PartitionEnsureResult(
        created=created,
        existing=existing,
        migrated_from_default=total_migrated,
    )


async def prune_expired_partitions(
    session: AsyncSession,
    retention_days: int = 60,
    now_utc: datetime | None = None,
    dry_run: bool = True,
) -> RetentionPruneResult:
    """
    Identify (and optionally drop when `dry_run=False`) daily partitions whose
    entire UTC day is strictly older than `now_utc - retention_days`.
    Never touches `buses`, `devices`, `latest_positions`, or `telemetry_history_default`.
    """
    ref_now = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc)
    cutoff_dt = ref_now - timedelta(days=retention_days)
    cutoff_date = cutoff_dt.date()

    partitions = await list_telemetry_partitions(session)
    eligible: list[str] = []
    for name in partitions:
        part_day = parse_partition_date(name)
        if part_day is None:
            continue
        # Partition covers [part_day 00:00Z, (part_day + 1d) 00:00Z).
        # Drop only when the entire partition day is strictly before cutoff_date.
        if (part_day + timedelta(days=1)) <= cutoff_date:
            eligible.append(name)

    default_expired = int(
        (
            await session.scalar(
                text(
                    """
                    SELECT count(*)
                    FROM telemetry_history_default
                    WHERE fix_time < :cutoff_dt
                    """
                ),
                {"cutoff_dt": cutoff_dt},
            )
        )
        or 0
    )

    dropped: list[str] = []
    if not dry_run:
        for name in eligible:
            # Double-check regex before DDL execution
            if DAILY_PARTITION_RE.match(name):
                await session.execute(text(f"DROP TABLE IF EXISTS {name}"))
                dropped.append(name)
        await session.commit()

    return RetentionPruneResult(
        cutoff_date=cutoff_date,
        dry_run=dry_run,
        eligible_partitions=eligible,
        dropped_partitions=dropped,
        default_partition_expired_rows=default_expired,
    )


async def _run_cli(args: argparse.Namespace) -> None:
    settings = get_settings()
    engine = create_db_engine(settings)
    factory = create_session_factory(engine)
    try:
        async with factory() as session:
            if args.command == "ensure-partitions":
                res = await ensure_partitions(
                    session,
                    days_ahead=args.days_ahead,
                    days_back=args.days_back,
                )
                print(
                    f"ensure_partitions created={len(res.created)} "
                    f"existing={len(res.existing)} "
                    f"migrated_from_default={res.migrated_from_default} "
                    f"created_names={res.created}"
                )
            elif args.command == "prune":
                dry_run = not args.execute
                res = await prune_expired_partitions(
                    session,
                    retention_days=args.retention_days,
                    dry_run=dry_run,
                )
                print(
                    f"prune_retention dry_run={res.dry_run} "
                    f"cutoff_date={res.cutoff_date.isoformat()} "
                    f"eligible={res.eligible_partitions} "
                    f"dropped={res.dropped_partitions} "
                    f"default_expired_rows={res.default_partition_expired_rows}"
                )
    finally:
        await engine.dispose()


def main() -> None:
    settings = get_settings()
    parser = argparse.ArgumentParser(
        description="SJIT Smart Fleet telemetry partition and retention maintenance"
    )
    sub = parser.add_subparsers(dest="command", required=True)

    ensure_cmd = sub.add_parser(
        "ensure-partitions",
        help="Idempotently create daily telemetry_history partitions",
    )
    ensure_cmd.add_argument(
        "--days-ahead",
        type=int,
        default=settings.partition_days_ahead,
    )
    ensure_cmd.add_argument("--days-back", type=int, default=1)

    prune_cmd = sub.add_parser(
        "prune",
        help="Prune daily partitions older than retention_days (dry-run by default)",
    )
    prune_cmd.add_argument(
        "--retention-days",
        type=int,
        default=settings.retention_days,
    )
    prune_cmd.add_argument(
        "--execute",
        action="store_true",
        help="Actually drop eligible partitions (default is dry-run)",
    )

    args = parser.parse_args()
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    asyncio.run(_run_cli(args))


if __name__ == "__main__":
    main()
