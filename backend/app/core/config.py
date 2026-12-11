from __future__ import annotations

import logging
import secrets
import sys
from functools import lru_cache
from typing import Annotated, Literal

from pydantic import Field, PrivateAttr, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

EnvironmentType = Literal["development", "staging", "production", "test"]
LogLevelType = Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"]


class Settings(BaseSettings):
    """Application settings loaded from environment variables or .env."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_name: str = Field(default="SJIT Smart Fleet Backend", min_length=1)
    environment: EnvironmentType = "development"
    log_level: LogLevelType = "INFO"
    api_host: str = Field(default="0.0.0.0", min_length=1)
    api_port: int = Field(default=8000, ge=1, le=65535)
    api_prefix: str = Field(default="/api", min_length=1)
    allowed_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:4173",
            "http://127.0.0.1:4173",
            "http://localhost:8000",
            "http://127.0.0.1:8000",
        ]
    )

    # Database settings (PostgreSQL + PostGIS via Psycopg 3 async driver)
    database_url: str = Field(
        default="postgresql+psycopg://sjit_fleet:sjit_fleet_dev@localhost:5432/sjit_fleet",
        min_length=1,
    )
    db_pool_size: int = Field(default=5, ge=1, le=50)
    db_max_overflow: int = Field(default=5, ge=0, le=50)
    db_pool_timeout: int = Field(default=10, ge=1, le=120)
    db_echo: bool = False

    # MQTT & Ingestion settings
    mqtt_host: str = Field(default="mosquitto", min_length=1)
    mqtt_port: int = Field(default=1883, ge=1, le=65535)
    mqtt_user: str = Field(default="sjit_ingest", min_length=1)
    mqtt_password: str = Field(default="sjit_mqtt_dev", min_length=1)
    mqtt_topic_prefix: str = Field(default="sjit/fleet", min_length=1)
    mqtt_keepalive_s: int = Field(default=60, ge=5, le=300)
    mqtt_tls_enabled: bool = False
    mqtt_ca_certs: str = ""
    ingest_queue_maxsize: int = Field(default=2000, ge=10, le=50000)

    # Authentication & Session settings
    require_auth: bool = True
    jwt_secret_key: str = Field(
        default_factory=lambda: f"ephemeral-dev-only-{secrets.token_urlsafe(32)}",
        min_length=16,
    )
    jwt_expire_minutes: int = Field(default=480, ge=1, le=10080)
    auth_cookie_name: str = Field(default="sjit_session", min_length=1)
    auth_cookie_secure: bool = False
    login_rate_limit_attempts: int = Field(default=5, ge=1, le=100)
    login_rate_limit_window_s: int = Field(default=60, ge=1, le=3600)

    # Partitioning & Retention settings
    retention_days: int = Field(default=60, ge=1, le=3650)
    partition_days_ahead: int = Field(default=7, ge=1, le=90)

    @field_validator("jwt_secret_key", mode="before")
    @classmethod
    def default_ephemeral_jwt_secret(cls, value: object) -> object:
        if value is None or (isinstance(value, str) and not value.strip()):
            return f"ephemeral-dev-only-{secrets.token_urlsafe(32)}"
        return value

    @model_validator(mode="after")
    def validate_production_security(self) -> Settings:
        if self.environment != "production":
            return self
        if self.jwt_secret_key.startswith("ephemeral-dev-only-"):
            raise ValueError("JWT_SECRET_KEY must be explicitly set in production.")
        if not self.require_auth:
            raise ValueError("REQUIRE_AUTH must be true in production.")
        if not self.auth_cookie_secure:
            raise ValueError("AUTH_COOKIE_SECURE must be true in production.")
        if len(self.jwt_secret_key) < 32:
            raise ValueError("JWT_SECRET_KEY must be at least 32 characters in production.")
        if "sjit_fleet_dev" in self.database_url:
            raise ValueError("Default development database password cannot be used in production.")
        if self.mqtt_password == "sjit_mqtt_dev":
            raise ValueError("Default development MQTT password cannot be used in production.")
        if not self.allowed_origins or "*" in self.allowed_origins:
            raise ValueError("Explicit ALLOWED_ORIGINS without '*' are required in production.")
        return self

    @field_validator("log_level", mode="before")
    @classmethod
    def normalize_log_level(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip().upper()
        return value

    @field_validator("api_prefix")
    @classmethod
    def normalize_api_prefix(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned.startswith("/"):
            cleaned = f"/{cleaned}"
        return cleaned.rstrip("/") or "/api"

    @field_validator("allowed_origins", mode="before")
    @classmethod
    def parse_allowed_origins(cls, value: object) -> object:
        if isinstance(value, str):
            raw = value.strip()
            if not raw:
                return []
            if raw.startswith("["):
                import json

                return json.loads(raw)
            return [origin.strip() for origin in raw.split(",") if origin.strip()]
        return value


def configure_logging(log_level: LogLevelType) -> logging.Logger:
    """Configure structured key-value stdout logging for the backend."""
    formatter = logging.Formatter(
        fmt="%(asctime)s level=%(levelname)s logger=%(name)s msg=%(message)s",
        datefmt="%Y-%m-%dT%H:%M:%SZ",
    )
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(formatter)

    root_logger = logging.getLogger()
    root_logger.handlers.clear()
    root_logger.addHandler(handler)
    root_logger.setLevel(getattr(logging, log_level))

    return logging.getLogger("sjit.backend")


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()
