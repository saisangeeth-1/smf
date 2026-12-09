from __future__ import annotations

from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Any

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import Settings, configure_logging, get_settings


def utc_now_iso() -> str:
    return (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def create_app(settings: Settings | None = None) -> FastAPI:
    active_settings = settings or get_settings()
    logger = configure_logging(active_settings.log_level)

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        logger.info(
            "startup app_name=%s environment=%s api_prefix=%s",
            active_settings.app_name,
            active_settings.environment,
            active_settings.api_prefix,
        )
        application.state.started_at = utc_now_iso()
        try:
            yield
        finally:
            logger.info("shutdown app_name=%s", active_settings.app_name)

    application = FastAPI(
        title=active_settings.app_name,
        version="0.1.0",
        docs_url="/docs",
        redoc_url="/redoc",
        lifespan=lifespan,
    )
    application.state.settings = active_settings

    application.add_middleware(
        CORSMiddleware,
        allow_origins=active_settings.allowed_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    @application.get(f"{active_settings.api_prefix}/health", tags=["health"])
    async def get_health() -> dict[str, Any]:
        return {
            "status": "ok",
            "service": active_settings.app_name,
            "environment": active_settings.environment,
            "server_time": utc_now_iso(),
            "dependencies": {
                "database": "not_configured",
                "mqtt": "not_configured",
            },
        }

    return application


app = create_app()
