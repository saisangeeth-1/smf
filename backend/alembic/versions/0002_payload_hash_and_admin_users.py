"""Add payload_hash columns and admin_users table.

Revision ID: 0002_payload_hash_admin
Revises: 0001_initial_fleet_schema
Create Date: 2026-12-10 05:50:00
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0002_payload_hash_admin"
down_revision: Union[str, Sequence[str], None] = "0001_initial_fleet_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "telemetry_history",
        sa.Column("payload_hash", sa.String(length=64), nullable=True),
    )
    op.add_column(
        "latest_positions",
        sa.Column("payload_hash", sa.String(length=64), nullable=True),
    )
    op.create_table(
        "admin_users",
        sa.Column("id", sa.Integer(), sa.Identity(always=False), nullable=False),
        sa.Column("username", sa.String(length=64), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column(
            "token_version", sa.Integer(), nullable=False, server_default=sa.text("1")
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("username"),
    )


def downgrade() -> None:
    op.drop_table("admin_users")
    op.drop_column("latest_positions", "payload_hash")
    op.drop_column("telemetry_history", "payload_hash")
