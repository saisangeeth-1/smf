from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router as api_router, ws_telemetry_handler
from app.core.config import Settings, configure_logging, get_settings
from app.core.security import LoginRateLimiter
from app.db.session import create_db_engine, create_session_factory
from app.services.ingest import TelemetryIngestor
from app.services.mqtt_client import MqttTelemetryClient
from app.services.ws_manager import (
    HEARTBEAT_INTERVAL_SECONDS,
    WsConnectionManager,
    utc_now_iso,
)


def create_app(
    settings: Settings | None = None,
    enable_mqtt: bool | None = None,
) -> FastAPI:
    active_settings = settings or get_settings()
    logger = configure_logging(active_settings.log_level)
    db_engine = create_db_engine(active_settings)
    session_factory = create_session_factory(db_engine)
    ws_manager = WsConnectionManager()

    ingestor = TelemetryIngestor(
        session_factory=session_factory,
        topic_prefix=active_settings.mqtt_topic_prefix,
        max_queue_size=active_settings.ingest_queue_maxsize,
        on_committed=ws_manager.broadcast_position,
    )

    should_enable_mqtt = (
        enable_mqtt
        if enable_mqtt is not None
        else active_settings.environment != "test"
    )

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        logger.info(
            "startup app_name=%s environment=%s api_prefix=%s mqtt_enabled=%s",
            active_settings.app_name,
            active_settings.environment,
            active_settings.api_prefix,
            should_enable_mqtt,
        )
        application.state.started_at = utc_now_iso()

        ingestor.start()
        mqtt_client: MqttTelemetryClient | None = None
        if should_enable_mqtt:
            loop = asyncio.get_running_loop()
            mqtt_client = MqttTelemetryClient(
                settings=active_settings,
                loop=loop,
                on_message=ingestor.enqueue,
            )
            ingestor.set_ack_callback(mqtt_client.ack_message)
            ingestor.set_on_db_recovered(mqtt_client.request_reconnect)
            mqtt_client.start()
        application.state.mqtt_client = mqtt_client

        stop_heartbeat = asyncio.Event()

        async def _heartbeat_loop() -> None:
            while not stop_heartbeat.is_set():
                try:
                    await asyncio.wait_for(
                        stop_heartbeat.wait(),
                        timeout=HEARTBEAT_INTERVAL_SECONDS,
                    )
                except asyncio.TimeoutError:
                    if ws_manager.client_count > 0:
                        await ws_manager.disconnect_expired()
                        if ws_manager.client_count > 0:
                            ws_manager.broadcast_heartbeat()

        heartbeat_task = asyncio.create_task(_heartbeat_loop())

        try:
            yield
        finally:
            stop_heartbeat.set()
            heartbeat_task.cancel()
            await asyncio.gather(heartbeat_task, return_exceptions=True)

            if mqtt_client is not None:
                mqtt_client.stop()
            await ingestor.stop()
            await ws_manager.disconnect_all()
            await db_engine.dispose()
            logger.info("shutdown app_name=%s", active_settings.app_name)

    application = FastAPI(
        title=active_settings.app_name,
        version="0.2.0",
        docs_url="/docs",
        redoc_url="/redoc",
        lifespan=lifespan,
    )
    application.state.settings = active_settings
    application.state.db_engine = db_engine
    application.state.db_session_factory = session_factory
    application.state.ws_manager = ws_manager
    application.state.ingestor = ingestor
    application.state.mqtt_client = None
    application.state.login_rate_limiter = LoginRateLimiter(
        max_attempts=active_settings.login_rate_limit_attempts,
        window_s=active_settings.login_rate_limit_window_s,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=active_settings.allowed_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    application.include_router(api_router, prefix=active_settings.api_prefix)

    @application.websocket("/ws/telemetry")
    async def ws_telemetry(websocket: WebSocket) -> None:
        await ws_telemetry_handler(websocket)

    return application


app = create_app()
