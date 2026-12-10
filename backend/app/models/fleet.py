from __future__ import annotations

from datetime import datetime
from typing import Any

from geoalchemy2 import Geography, WKTElement
from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Identity,
    Index,
    Integer,
    SmallInteger,
    String,
    event,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


def make_point_wkt(longitude: float, latitude: float) -> WKTElement:
    """Build a WGS84 (SRID 4326) POINT WKTElement in (lon, lat) order."""
    return WKTElement(f"POINT({longitude} {latitude})", srid=4326)


class Bus(Base):
    __tablename__ = "buses"

    bus_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    registration: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    route_name: Mapped[str] = mapped_column(String(128), nullable=False)
    display_name: Mapped[str] = mapped_column(String(128), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_dev_seed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    device: Mapped[Device | None] = relationship(back_populates="bus", uselist=False)
    latest_position: Mapped[LatestPosition | None] = relationship(
        back_populates="bus", uselist=False
    )


class Device(Base):
    __tablename__ = "devices"

    device_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    bus_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("buses.bus_id", ondelete="RESTRICT"),
        unique=True,
        nullable=False,
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_dev_seed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    bus: Mapped[Bus] = relationship(back_populates="device")


class TelemetryHistory(Base):
    __tablename__ = "telemetry_history"
    __table_args__ = (
        CheckConstraint("schema_version >= 1", name="ck_th_schema_version"),
        CheckConstraint("sequence >= 0", name="ck_th_sequence_nonneg"),
        CheckConstraint("latitude >= -90 AND latitude <= 90", name="ck_th_lat_range"),
        CheckConstraint("longitude >= -180 AND longitude <= 180", name="ck_th_lon_range"),
        CheckConstraint("NOT (latitude = 0 AND longitude = 0)", name="ck_th_not_null_island"),
        CheckConstraint("speed_kmh >= 0 AND speed_kmh <= 200", name="ck_th_speed_range"),
        CheckConstraint("heading_deg >= 0 AND heading_deg <= 360", name="ck_th_heading_range"),
        Index("ix_telemetry_history_bus_fix_time", "bus_id", "fix_time"),
        {"postgresql_partition_by": "RANGE (fix_time)"},
    )

    id: Mapped[int] = mapped_column(
        BigInteger, Identity(always=False), primary_key=True
    )
    fix_time: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), primary_key=True, nullable=False
    )
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    schema_version: Mapped[int] = mapped_column(SmallInteger, default=1, nullable=False)
    bus_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("buses.bus_id", ondelete="RESTRICT"),
        nullable=False,
    )
    device_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("devices.device_id", ondelete="RESTRICT"),
        nullable=False,
    )
    sequence: Mapped[int] = mapped_column(Integer, nullable=False)
    latitude: Mapped[float] = mapped_column(Float(precision=53), nullable=False)
    longitude: Mapped[float] = mapped_column(Float(precision=53), nullable=False)
    speed_kmh: Mapped[float] = mapped_column(Float(precision=53), nullable=False)
    heading_deg: Mapped[float] = mapped_column(Float(precision=53), nullable=False)
    gps_valid: Mapped[bool] = mapped_column(Boolean, nullable=False)
    payload_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    location: Mapped[Any] = mapped_column(
        Geography(geometry_type="POINT", srid=4326, spatial_index=True),
        nullable=False,
    )


class LatestPosition(Base):
    __tablename__ = "latest_positions"
    __table_args__ = (
        CheckConstraint("schema_version >= 1", name="ck_lp_schema_version"),
        CheckConstraint("sequence >= 0", name="ck_lp_sequence_nonneg"),
        CheckConstraint("latitude >= -90 AND latitude <= 90", name="ck_lp_lat_range"),
        CheckConstraint("longitude >= -180 AND longitude <= 180", name="ck_lp_lon_range"),
        CheckConstraint("NOT (latitude = 0 AND longitude = 0)", name="ck_lp_not_null_island"),
        CheckConstraint("speed_kmh >= 0 AND speed_kmh <= 200", name="ck_lp_speed_range"),
        CheckConstraint("heading_deg >= 0 AND heading_deg <= 360", name="ck_lp_heading_range"),
    )

    bus_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("buses.bus_id", ondelete="RESTRICT"),
        primary_key=True,
    )
    device_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("devices.device_id", ondelete="RESTRICT"),
        nullable=False,
    )
    schema_version: Mapped[int] = mapped_column(SmallInteger, default=1, nullable=False)
    sequence: Mapped[int] = mapped_column(Integer, nullable=False)
    latitude: Mapped[float] = mapped_column(Float(precision=53), nullable=False)
    longitude: Mapped[float] = mapped_column(Float(precision=53), nullable=False)
    speed_kmh: Mapped[float] = mapped_column(Float(precision=53), nullable=False)
    heading_deg: Mapped[float] = mapped_column(Float(precision=53), nullable=False)
    gps_valid: Mapped[bool] = mapped_column(Boolean, nullable=False)
    fix_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    payload_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    location: Mapped[Any] = mapped_column(
        Geography(geometry_type="POINT", srid=4326, spatial_index=True),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    bus: Mapped[Bus] = relationship(back_populates="latest_position")


class AdminUser(Base):
    __tablename__ = "admin_users"

    id: Mapped[int] = mapped_column(Integer, Identity(always=False), primary_key=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    token_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    last_login_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


def _sync_location(_mapper: Any, _connection: Any, target: Any) -> None:
    if target.latitude is not None and target.longitude is not None:
        target.location = make_point_wkt(target.longitude, target.latitude)


event.listen(TelemetryHistory, "before_insert", _sync_location)
event.listen(LatestPosition, "before_insert", _sync_location)
event.listen(LatestPosition, "before_update", _sync_location)
