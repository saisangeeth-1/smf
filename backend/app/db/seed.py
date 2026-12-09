from __future__ import annotations

import asyncio
from dataclasses import dataclass
import sys

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.session import create_db_engine, create_session_factory
from app.models.fleet import Bus, Device

DEV_BUS_COUNT = 120
DEV_ROUTE_NAMES = ("OMR Express", "Velachery - Sholinganallur")


@dataclass(frozen=True)
class SeedResult:
    buses_inserted: int
    devices_inserted: int
    total_buses: int
    total_devices: int


async def seed_dev_fleet(
    session: AsyncSession,
    count: int = DEV_BUS_COUNT,
) -> SeedResult:
    """
    Idempotently seed development buses and devices (`is_dev_seed=True`).
    Never seeds telemetry_history or latest_positions.
    """
    bus_rows = []
    device_rows = []
    for idx in range(count):
        num = f"{idx + 1:03d}"
        bus_id = f"BUS_{num}"
        device_id = f"DEV_{num}"
        route_name = DEV_ROUTE_NAMES[idx % len(DEV_ROUTE_NAMES)]
        bus_rows.append(
            {
                "bus_id": bus_id,
                "registration": f"TN-09-SJ-{idx + 1:04d}",
                "route_name": route_name,
                "display_name": f"SJIT Bus {num} ({route_name})",
                "is_active": True,
                "is_dev_seed": True,
            }
        )
        device_rows.append(
            {
                "device_id": device_id,
                "bus_id": bus_id,
                "is_active": True,
                "is_dev_seed": True,
            }
        )

    bus_stmt = (
        pg_insert(Bus)
        .values(bus_rows)
        .on_conflict_do_nothing(index_elements=[Bus.bus_id])
        .returning(Bus.bus_id)
    )
    bus_res = await session.execute(bus_stmt)
    buses_inserted = len(bus_res.scalars().all())

    device_stmt = (
        pg_insert(Device)
        .values(device_rows)
        .on_conflict_do_nothing(index_elements=[Device.device_id])
        .returning(Device.device_id)
    )
    device_res = await session.execute(device_stmt)
    devices_inserted = len(device_res.scalars().all())
    await session.commit()

    total_buses = int((await session.scalar(select(func.count()).select_from(Bus))) or 0)
    total_devices = int(
        (await session.scalar(select(func.count()).select_from(Device))) or 0
    )

    return SeedResult(
        buses_inserted=buses_inserted,
        devices_inserted=devices_inserted,
        total_buses=total_buses,
        total_devices=total_devices,
    )


async def _main() -> None:
    settings = get_settings()
    if settings.environment == "production":
        raise RuntimeError("Development seed command must not run in production")

    engine = create_db_engine(settings)
    session_factory = create_session_factory(engine)
    try:
        async with session_factory() as session:
            result = await seed_dev_fleet(session)
            print(
                f"seed_complete buses_inserted={result.buses_inserted} "
                f"devices_inserted={result.devices_inserted} "
                f"total_buses={result.total_buses} total_devices={result.total_devices}"
            )
    finally:
        await engine.dispose()


if __name__ == "__main__":
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    asyncio.run(_main())
