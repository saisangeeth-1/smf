from __future__ import annotations

from datetime import datetime, timedelta, timezone
import math
from typing import Literal

from pydantic import BaseModel, Field

BusCountOption = Literal[1, 10, 30, 60, 120]
VALID_BUS_COUNTS: tuple[int, ...] = (1, 10, 30, 60, 120)
MAX_FUTURE_FIX_SECONDS = 300


def utc_now_iso(now: datetime | None = None) -> str:
    dt = now or datetime.now(timezone.utc)
    return dt.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def parse_iso_datetime(value: str) -> datetime:
    normalized = value[:-1] + "+00:00" if value.endswith("Z") else value
    dt = datetime.fromisoformat(normalized)
    if dt.tzinfo is None:
        raise ValueError("Timestamp must include timezone offset")
    return dt.astimezone(timezone.utc)


class TelemetryReading(BaseModel):
    schema_version: int = 1
    bus_id: str = Field(min_length=1)
    device_id: str = Field(min_length=1)
    sequence: int = Field(ge=0)
    latitude: float
    longitude: float
    speed_kmh: float
    heading_deg: float
    gps_valid: bool
    fix_time: str
    received_at: str


class BusMetadata(BaseModel):
    bus_id: str = Field(min_length=1)
    registration: str = Field(min_length=1)
    route_name: str = Field(min_length=1)
    device_id: str = Field(min_length=1)


class LatestPositionsResponse(BaseModel):
    server_time: str
    positions: list[TelemetryReading]


class FaultConfig(BaseModel):
    duplicate_packet: bool = False
    out_of_order_packet: bool = False
    invalid_coordinates: bool = False
    gps_failure: bool = False
    device_silence: bool = False
    ws_disconnection: bool = False
    snapshot_failure: bool = False
    snapshot_delay_ms: int = Field(default=0, ge=0, le=30000)
    sequence_reset: bool = False
    feed_silence: bool = False


class SimulatorConfigUpdate(BaseModel):
    bus_count: BusCountOption | None = None
    faults: FaultConfig | None = None


def validate_telemetry_payload(
    raw: dict[str, object],
    now: datetime | None = None,
) -> tuple[TelemetryReading | None, str | None]:
    """
    Validates incoming telemetry against API-CONTRACT.md section 2 rules before
    allowing it into canonical in-memory state.
    """
    try:
        reading = TelemetryReading.model_validate(raw)
    except Exception as exc:
        return None, f"schema_error: {exc}"

    if reading.schema_version != 1:
        return None, "unsupported_schema_version"

    if not (math.isfinite(reading.latitude) and -90.0 <= reading.latitude <= 90.0):
        return None, "invalid_latitude"
    if not (math.isfinite(reading.longitude) and -180.0 <= reading.longitude <= 180.0):
        return None, "invalid_longitude"
    if reading.latitude == 0.0 and reading.longitude == 0.0:
        return None, "null_island_coordinates"

    if not (math.isfinite(reading.speed_kmh) and 0.0 <= reading.speed_kmh <= 200.0):
        return None, "invalid_speed"
    if not (math.isfinite(reading.heading_deg) and 0.0 <= reading.heading_deg <= 360.0):
        return None, "invalid_heading"

    try:
        fix_dt = parse_iso_datetime(reading.fix_time)
        parse_iso_datetime(reading.received_at)
    except Exception:
        return None, "invalid_timestamp"

    ref_now = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    if fix_dt > ref_now + timedelta(seconds=MAX_FUTURE_FIX_SECONDS):
        return None, "future_fix_time"

    return reading, None
