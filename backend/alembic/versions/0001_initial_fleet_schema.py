"""Initial fleet schema with PostGIS and partitioned telemetry_history.

Revision ID: 0001_initial_fleet_schema
Revises:
Create Date: 2026-12-10 00:15:00
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import geoalchemy2
import sqlalchemy as sa


revision: str = "0001_initial_fleet_schema"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS postgis;")

    op.create_table(
        "buses",
        sa.Column("bus_id", sa.String(length=64), nullable=False),
        sa.Column("registration", sa.String(length=32), nullable=False),
        sa.Column("route_name", sa.String(length=128), nullable=False),
        sa.Column("display_name", sa.String(length=128), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("is_dev_seed", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("bus_id"),
        sa.UniqueConstraint("registration"),
    )

    op.create_table(
        "devices",
        sa.Column("device_id", sa.String(length=64), nullable=False),
        sa.Column("bus_id", sa.String(length=64), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("is_dev_seed", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["bus_id"], ["buses.bus_id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("device_id"),
        sa.UniqueConstraint("bus_id"),
    )

    op.create_table(
        "telemetry_history",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("fix_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("schema_version", sa.SmallInteger(), nullable=False),
        sa.Column("bus_id", sa.String(length=64), nullable=False),
        sa.Column("device_id", sa.String(length=64), nullable=False),
        sa.Column("sequence", sa.Integer(), nullable=False),
        sa.Column("latitude", sa.Float(precision=53), nullable=False),
        sa.Column("longitude", sa.Float(precision=53), nullable=False),
        sa.Column("speed_kmh", sa.Float(precision=53), nullable=False),
        sa.Column("heading_deg", sa.Float(precision=53), nullable=False),
        sa.Column("gps_valid", sa.Boolean(), nullable=False),
        sa.Column(
            "location",
            geoalchemy2.types.Geography(
                geometry_type="POINT",
                srid=4326,
                from_text="ST_GeogFromText",
                name="geography",
                nullable=False,
            ),
            nullable=False,
        ),
        sa.CheckConstraint("schema_version >= 1", name="ck_th_schema_version"),
        sa.CheckConstraint("sequence >= 0", name="ck_th_sequence_nonneg"),
        sa.CheckConstraint(
            "latitude >= -90 AND latitude <= 90", name="ck_th_lat_range"
        ),
        sa.CheckConstraint(
            "longitude >= -180 AND longitude <= 180", name="ck_th_lon_range"
        ),
        sa.CheckConstraint(
            "NOT (latitude = 0 AND longitude = 0)", name="ck_th_not_null_island"
        ),
        sa.CheckConstraint(
            "speed_kmh >= 0 AND speed_kmh <= 200", name="ck_th_speed_range"
        ),
        sa.CheckConstraint(
            "heading_deg >= 0 AND heading_deg <= 360", name="ck_th_heading_range"
        ),
        sa.ForeignKeyConstraint(["bus_id"], ["buses.bus_id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["device_id"], ["devices.device_id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id", "fix_time"),
        postgresql_partition_by="RANGE (fix_time)",
    )
    op.create_index(
        "ix_telemetry_history_bus_fix_time",
        "telemetry_history",
        ["bus_id", "fix_time"],
        unique=False,
    )
    op.execute(
        "CREATE TABLE telemetry_history_default PARTITION OF telemetry_history DEFAULT;"
    )

    op.create_table(
        "latest_positions",
        sa.Column("bus_id", sa.String(length=64), nullable=False),
        sa.Column("device_id", sa.String(length=64), nullable=False),
        sa.Column("schema_version", sa.SmallInteger(), nullable=False),
        sa.Column("sequence", sa.Integer(), nullable=False),
        sa.Column("latitude", sa.Float(precision=53), nullable=False),
        sa.Column("longitude", sa.Float(precision=53), nullable=False),
        sa.Column("speed_kmh", sa.Float(precision=53), nullable=False),
        sa.Column("heading_deg", sa.Float(precision=53), nullable=False),
        sa.Column("gps_valid", sa.Boolean(), nullable=False),
        sa.Column("fix_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "location",
            geoalchemy2.types.Geography(
                geometry_type="POINT",
                srid=4326,
                from_text="ST_GeogFromText",
                name="geography",
                nullable=False,
            ),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("schema_version >= 1", name="ck_lp_schema_version"),
        sa.CheckConstraint("sequence >= 0", name="ck_lp_sequence_nonneg"),
        sa.CheckConstraint(
            "latitude >= -90 AND latitude <= 90", name="ck_lp_lat_range"
        ),
        sa.CheckConstraint(
            "longitude >= -180 AND longitude <= 180", name="ck_lp_lon_range"
        ),
        sa.CheckConstraint(
            "NOT (latitude = 0 AND longitude = 0)", name="ck_lp_not_null_island"
        ),
        sa.CheckConstraint(
            "speed_kmh >= 0 AND speed_kmh <= 200", name="ck_lp_speed_range"
        ),
        sa.CheckConstraint(
            "heading_deg >= 0 AND heading_deg <= 360", name="ck_lp_heading_range"
        ),
        sa.ForeignKeyConstraint(["bus_id"], ["buses.bus_id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["device_id"], ["devices.device_id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("bus_id"),
    )


def downgrade() -> None:
    op.drop_table("latest_positions")
    op.drop_index("ix_telemetry_history_bus_fix_time", table_name="telemetry_history")
    op.drop_table("telemetry_history")
    op.drop_table("devices")
    op.drop_table("buses")
