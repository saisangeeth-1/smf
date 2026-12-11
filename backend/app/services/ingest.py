from __future__ import annotations

import asyncio
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone
import hashlib
import json
import logging
import math
from typing import Any, Callable

from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import insert, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models.fleet import (
    Bus,
    Device,
    LatestPosition,
    TelemetryHistory,
    make_point_wkt,
)
from app.services.mqtt_client import extract_bus_id_from_topic

logger = logging.getLogger("sjit.backend.ingest")

MAX_FUTURE_FIX_SECONDS = 300


def _iso_utc(dt: datetime) -> str:
    return (
        dt.astimezone(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def compute_payload_hash(
    device_id: str,
    sequence: int,
    fix_time: datetime,
    latitude: float,
    longitude: float,
    speed_kmh: float,
    heading_deg: float,
    gps_valid: bool,
) -> str:
    """
    Deterministic SHA-256 identity of the telemetry reading's canonical fields.
    Stored durably in PostgreSQL for auditability and future sequence-reuse
    disambiguation once embedded-team sign-off is obtained.
    """
    canonical = (
        f"{device_id}|{sequence}|{_iso_utc(fix_time)}|"
        f"{latitude:.6f}|{longitude:.6f}|{speed_kmh:.2f}|{heading_deg:.2f}|{int(gps_valid)}"
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


class TelemetryInboundSchema(BaseModel):
    """Pydantic validation matching docs/API-CONTRACT.md section 1 & 2."""

    schema_version: int
    bus_id: str = Field(min_length=1, max_length=64)
    device_id: str = Field(min_length=1, max_length=64)
    sequence: int = Field(ge=0)
    latitude: float
    longitude: float
    speed_kmh: float
    heading_deg: float
    gps_valid: bool
    fix_time: datetime
    satellites: int | None = Field(default=None, ge=0)
    hdop: float | None = Field(default=None, ge=0)
    battery_v: float | None = None
    signal_rssi: float | None = None

    @field_validator("schema_version")
    @classmethod
    def check_schema_version(cls, value: int) -> int:
        if value != 1:
            raise ValueError("Unsupported schema_version")
        return value

    @field_validator("latitude")
    @classmethod
    def check_latitude(cls, value: float) -> float:
        if not (math.isfinite(value) and -90.0 <= value <= 90.0):
            raise ValueError("Latitude out of range (-90..90)")
        return value

    @field_validator("longitude")
    @classmethod
    def check_longitude(cls, value: float) -> float:
        if not (math.isfinite(value) and -180.0 <= value <= 180.0):
            raise ValueError("Longitude out of range (-180..180)")
        return value

    @field_validator("speed_kmh")
    @classmethod
    def check_speed(cls, value: float) -> float:
        if not (math.isfinite(value) and 0.0 <= value <= 200.0):
            raise ValueError("speed_kmh out of range (0..200)")
        return value

    @field_validator("heading_deg")
    @classmethod
    def check_heading(cls, value: float) -> float:
        if not (math.isfinite(value) and 0.0 <= value <= 360.0):
            raise ValueError("heading_deg out of range (0..360)")
        return value

    @field_validator("fix_time")
    @classmethod
    def check_fix_time(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("fix_time must include timezone offset")
        utc_dt = value.astimezone(timezone.utc)
        if utc_dt > datetime.now(timezone.utc) + timedelta(
            seconds=MAX_FUTURE_FIX_SECONDS
        ):
            raise ValueError("fix_time too far in the future")
        return utc_dt

    @model_validator(mode="after")
    def check_not_null_island(self) -> TelemetryInboundSchema:
        if self.latitude == 0.0 and self.longitude == 0.0:
            raise ValueError("Coordinates cannot both be 0")
        return self


def is_exact_duplicate(
    existing_device_id: str,
    existing_sequence: int,
    incoming_device_id: str,
    incoming_sequence: int,
) -> bool:
    """
    Isolated duplicate-detection rule per API-CONTRACT.md section 2:
    `(device_id, sequence)` equality. Kept isolated so MCU reboot
    sequence-reuse semantics can be refined after embedded-team sign-off.
    """
    return (
        existing_device_id == incoming_device_id
        and existing_sequence == incoming_sequence
    )


@dataclass(frozen=True)
class RawMqttEnvelope:
    topic: str
    payload: bytes
    received_at: datetime
    mid: int = 0
    qos: int = 0
    generation: int = 0


@dataclass
class IngestMetrics:
    received: int = 0
    accepted: int = 0
    rejected_invalid: int = 0
    rejected_topic_mismatch: int = 0
    rejected_unregistered: int = 0
    rejected_duplicate: int = 0
    rejected_out_of_order: int = 0
    gps_invalid: int = 0
    db_errors: int = 0
    queue_dropped: int = 0
    max_queue_depth: int = 0

    def to_dict(self) -> dict[str, int]:
        return asdict(self)


class TelemetryIngestor:
    """
    Bounded async ingestion worker consuming raw MQTT telemetry frames,
    validating against API-CONTRACT.md, persisting to PostgreSQL/PostGIS,
    acknowledging only after DB commit or terminal rejection (never on transient DB error),
    and emitting committed readings for WebSocket fanout.
    """

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        topic_prefix: str = "sjit/fleet",
        max_queue_size: int = 2000,
        on_committed: Callable[[dict[str, Any]], None] | None = None,
        ack_callback: Callable[[int, int, int], bool] | None = None,
        on_db_recovered: Callable[[], None] | None = None,
    ) -> None:
        self._session_factory = session_factory
        self._topic_prefix = topic_prefix
        self._queue: asyncio.Queue[RawMqttEnvelope] = asyncio.Queue(
            maxsize=max_queue_size
        )
        self._on_committed = on_committed
        self._ack_callback = ack_callback
        self._on_db_recovered = on_db_recovered
        self._needs_mqtt_redelivery = False
        self._metrics = IngestMetrics()
        self._worker_task: asyncio.Task[None] | None = None
        self._stop_event = asyncio.Event()

    @property
    def metrics(self) -> IngestMetrics:
        return self._metrics

    @property
    def queue_depth(self) -> int:
        return self._queue.qsize()

    def set_ack_callback(self, callback: Callable[[int, int, int], bool] | None) -> None:
        self._ack_callback = callback

    def set_on_db_recovered(self, callback: Callable[[], None] | None) -> None:
        self._on_db_recovered = callback

    def _ack(self, envelope: RawMqttEnvelope) -> None:
        if self._ack_callback is not None:
            self._ack_callback(envelope.mid, envelope.qos, envelope.generation)

    def enqueue(
        self,
        topic: str,
        payload: bytes,
        received_at: datetime,
        mid: int = 0,
        qos: int = 0,
        generation: int = 0,
    ) -> bool:
        """Non-blocking enqueue called safely from the asyncio event loop."""
        self._metrics.received += 1
        try:
            self._queue.put_nowait(
                RawMqttEnvelope(
                    topic=topic,
                    payload=payload,
                    received_at=received_at,
                    mid=mid,
                    qos=qos,
                    generation=generation,
                )
            )
            depth = self._queue.qsize()
            if depth > self._metrics.max_queue_depth:
                self._metrics.max_queue_depth = depth
            return True
        except asyncio.QueueFull:
            self._metrics.queue_dropped += 1
            if qos > 0:
                self._needs_mqtt_redelivery = True
            logger.warning("ingest_queue_full dropped_topic=%s mid=%s", topic, mid)
            return False

    def start(self) -> None:
        if self._worker_task is not None:
            return
        self._stop_event.clear()
        self._worker_task = asyncio.create_task(self._worker_loop())

    async def stop(self, drain_timeout_s: float = 3.0) -> None:
        self._stop_event.set()
        if self._worker_task is not None:
            try:
                await asyncio.wait_for(self._queue.join(), timeout=drain_timeout_s)
            except asyncio.TimeoutError:
                pass
            self._worker_task.cancel()
            await asyncio.gather(self._worker_task, return_exceptions=True)
            self._worker_task = None

    async def _worker_loop(self) -> None:
        while not self._stop_event.is_set() or not self._queue.empty():
            try:
                envelope = await asyncio.wait_for(self._queue.get(), timeout=0.25)
            except asyncio.TimeoutError:
                continue
            try:
                await self.process_envelope(envelope)
                if self._needs_mqtt_redelivery and self._queue.empty():
                    self._needs_mqtt_redelivery = False
                    if self._on_db_recovered is not None:
                        self._on_db_recovered()
            except Exception as exc:
                self._metrics.db_errors += 1
                self._needs_mqtt_redelivery = True
                logger.warning("ingest_db_error_unacked mid=%s error=%s", envelope.mid, exc)
            finally:
                self._queue.task_done()

    async def process_envelope(self, envelope: RawMqttEnvelope) -> dict[str, Any] | None:
        """
        Validate, persist, and commit a single telemetry envelope.
        - Terminal validation/contract rejections ack the MQTT message to prevent infinite redelivery.
        - Successful DB commits ack the MQTT message after commit.
        - Transient DB exceptions re-raise without acking so Mosquitto can redeliver.
        """
        topic_bus_id = extract_bus_id_from_topic(
            envelope.topic, self._topic_prefix
        )
        if topic_bus_id is None:
            self._metrics.rejected_invalid += 1
            self._ack(envelope)
            return None

        try:
            raw_obj = json.loads(envelope.payload.decode("utf-8"))
        except Exception:
            self._metrics.rejected_invalid += 1
            self._ack(envelope)
            return None

        try:
            parsed = TelemetryInboundSchema.model_validate(raw_obj)
        except Exception:
            self._metrics.rejected_invalid += 1
            self._ack(envelope)
            return None

        if parsed.bus_id != topic_bus_id:
            self._metrics.rejected_topic_mismatch += 1
            logger.warning(
                "topic_bus_mismatch topic_bus=%s payload_bus=%s",
                topic_bus_id,
                parsed.bus_id,
            )
            self._ack(envelope)
            return None

        received_at = envelope.received_at.astimezone(timezone.utc)
        payload_hash = compute_payload_hash(
            device_id=parsed.device_id,
            sequence=parsed.sequence,
            fix_time=parsed.fix_time,
            latitude=parsed.latitude,
            longitude=parsed.longitude,
            speed_kmh=parsed.speed_kmh,
            heading_deg=parsed.heading_deg,
            gps_valid=parsed.gps_valid,
        )

        async with self._session_factory() as session:
            try:
                assignment = (
                    await session.execute(
                        select(Bus.bus_id, Bus.is_active, Device.device_id, Device.is_active)
                        .join(Device, Device.bus_id == Bus.bus_id)
                        .where(Bus.bus_id == parsed.bus_id)
                    )
                ).first()

                if assignment is None:
                    self._metrics.rejected_unregistered += 1
                    await session.rollback()
                    self._ack(envelope)
                    return None

                _bus_id, bus_active, assigned_device_id, device_active = assignment
                if (
                    not bus_active
                    or not device_active
                    or assigned_device_id != parsed.device_id
                ):
                    self._metrics.rejected_unregistered += 1
                    await session.rollback()
                    self._ack(envelope)
                    return None

                existing = await session.scalar(
                    select(LatestPosition)
                    .where(LatestPosition.bus_id == parsed.bus_id)
                    .with_for_update()
                )

                if existing is not None:
                    if is_exact_duplicate(
                        existing.device_id,
                        existing.sequence,
                        parsed.device_id,
                        parsed.sequence,
                    ):
                        self._metrics.rejected_duplicate += 1
                        await session.rollback()
                        self._ack(envelope)
                        return None

                    existing_fix = existing.fix_time.astimezone(timezone.utc)
                    if parsed.fix_time < existing_fix:
                        self._metrics.rejected_out_of_order += 1
                        await session.rollback()
                        self._ack(envelope)
                        return None

                    if parsed.fix_time == existing_fix:
                        # Replayed GPS-loss heartbeats may have been superseded
                        # by another sequence at the same fix time.
                        seen_sequence = await session.scalar(
                            select(TelemetryHistory.sequence)
                            .where(
                                TelemetryHistory.bus_id == parsed.bus_id,
                                TelemetryHistory.fix_time == parsed.fix_time,
                                TelemetryHistory.device_id == parsed.device_id,
                                TelemetryHistory.sequence == parsed.sequence,
                            )
                            .limit(1)
                        )
                        if seen_sequence is not None:
                            self._metrics.rejected_duplicate += 1
                            await session.rollback()
                            self._ack(envelope)
                            return None

                effective_lat = parsed.latitude
                effective_lon = parsed.longitude
                effective_heading = parsed.heading_deg
                if not parsed.gps_valid and existing is not None:
                    effective_lat = existing.latitude
                    effective_lon = existing.longitude
                    effective_heading = existing.heading_deg

                if not parsed.gps_valid:
                    self._metrics.gps_invalid += 1

                history_point = make_point_wkt(parsed.longitude, parsed.latitude)
                latest_point = make_point_wkt(effective_lon, effective_lat)

                await session.execute(
                    insert(TelemetryHistory).values(
                        schema_version=parsed.schema_version,
                        bus_id=parsed.bus_id,
                        device_id=parsed.device_id,
                        sequence=parsed.sequence,
                        latitude=parsed.latitude,
                        longitude=parsed.longitude,
                        speed_kmh=parsed.speed_kmh,
                        heading_deg=parsed.heading_deg,
                        gps_valid=parsed.gps_valid,
                        fix_time=parsed.fix_time,
                        received_at=received_at,
                        payload_hash=payload_hash,
                        location=history_point,
                    )
                )

                latest_stmt = (
                    pg_insert(LatestPosition)
                    .values(
                        bus_id=parsed.bus_id,
                        device_id=parsed.device_id,
                        schema_version=parsed.schema_version,
                        sequence=parsed.sequence,
                        latitude=effective_lat,
                        longitude=effective_lon,
                        speed_kmh=parsed.speed_kmh,
                        heading_deg=effective_heading,
                        gps_valid=parsed.gps_valid,
                        fix_time=parsed.fix_time,
                        received_at=received_at,
                        payload_hash=payload_hash,
                        location=latest_point,
                    )
                    .on_conflict_do_update(
                        index_elements=[LatestPosition.bus_id],
                        set_={
                            "device_id": parsed.device_id,
                            "schema_version": parsed.schema_version,
                            "sequence": parsed.sequence,
                            "latitude": effective_lat,
                            "longitude": effective_lon,
                            "speed_kmh": parsed.speed_kmh,
                            "heading_deg": effective_heading,
                            "gps_valid": parsed.gps_valid,
                            "fix_time": parsed.fix_time,
                            "received_at": received_at,
                            "payload_hash": payload_hash,
                            "location": latest_point,
                        },
                    )
                )
                await session.execute(latest_stmt)
                await session.commit()
            except Exception:
                await session.rollback()
                raise

        # Acknowledge ONLY after DB commit succeeds
        self._ack(envelope)
        self._metrics.accepted += 1

        committed_payload: dict[str, Any] = {
            "schema_version": parsed.schema_version,
            "bus_id": parsed.bus_id,
            "device_id": parsed.device_id,
            "sequence": parsed.sequence,
            "latitude": effective_lat,
            "longitude": effective_lon,
            "speed_kmh": parsed.speed_kmh,
            "heading_deg": effective_heading,
            "gps_valid": parsed.gps_valid,
            "fix_time": _iso_utc(parsed.fix_time),
            "received_at": _iso_utc(received_at),
        }
        if self._on_committed is not None:
            self._on_committed(committed_payload)
        return committed_payload
