from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Request,
    Response,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.core.security import (
    WebSocketAuthError,
    WebSocketOriginError,
    authenticate_websocket,
    create_access_token,
    get_current_admin,
    is_allowed_origin,
    verify_password,
)
from app.db.session import check_db_health
from app.models.fleet import AdminUser, Bus, Device, LatestPosition
from app.services.ws_manager import utc_now_iso

router = APIRouter()


class BusMetadataOut(BaseModel):
    bus_id: str
    registration: str
    route_name: str
    device_id: str


class PositionOut(BaseModel):
    schema_version: int
    bus_id: str
    device_id: str
    sequence: int
    latitude: float
    longitude: float
    speed_kmh: float
    heading_deg: float
    gps_valid: bool
    fix_time: str
    received_at: str


class LatestPositionsOut(BaseModel):
    server_time: str
    positions: list[PositionOut]


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=256)


class AuthUserOut(BaseModel):
    username: str
    expires_at: str | None = None
    access_token: str | None = None


def _iso_utc(dt: Any) -> str:
    return (
        dt.astimezone(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


@router.get("/health", tags=["health"])
async def get_health(request: Request, response: Response) -> dict[str, Any]:
    db_engine = request.app.state.db_engine
    db_ok, db_status = await check_db_health(db_engine)

    mqtt_client = getattr(request.app.state, "mqtt_client", None)
    if mqtt_client is None:
        mqtt_ok = False
        mqtt_status = "not_configured"
    elif mqtt_client.is_connected:
        mqtt_ok = True
        mqtt_status = "ok"
    else:
        mqtt_ok = False
        mqtt_status = "disconnected"

    all_ok = db_ok and (mqtt_ok or mqtt_status == "not_configured")
    if not all_ok:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE

    ingestor = getattr(request.app.state, "ingestor", None)
    ws_manager = getattr(request.app.state, "ws_manager", None)

    return {
        "status": "ok" if all_ok else "degraded",
        "service": request.app.state.settings.app_name,
        "environment": request.app.state.settings.environment,
        "server_time": utc_now_iso(),
        "dependencies": {
            "database": db_status,
            "mqtt": mqtt_status,
        },
        "ws_clients": ws_manager.client_count if ws_manager is not None else 0,
        "ingest": ingestor.metrics.to_dict() if ingestor is not None else None,
        "ingest_queue_depth": ingestor.queue_depth if ingestor is not None else 0,
        "mqtt_ack_sent": mqtt_client.ack_sent if mqtt_client is not None else 0,
        "mqtt_ack_skipped_stale": (
            mqtt_client.ack_skipped_stale if mqtt_client is not None else 0
        ),
    }


@router.post("/auth/login", response_model=AuthUserOut, tags=["auth"])
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
) -> AuthUserOut:
    settings = request.app.state.settings
    rate_limiter = request.app.state.login_rate_limiter
    client_host = request.client.host if request.client is not None else "unknown"
    rate_key = f"{client_host}:{payload.username.strip()}"

    if rate_limiter.is_limited(rate_key):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed login attempts. Please wait and try again.",
        )

    session_factory = request.app.state.db_session_factory
    async with session_factory() as session:
        user = (
            await session.execute(
                select(AdminUser).where(AdminUser.username == payload.username.strip())
            )
        ).scalar_one_or_none()
        if (
            user is None
            or not user.is_active
            or not verify_password(payload.password, user.password_hash)
        ):
            rate_limiter.record_failure(rate_key)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid username or password",
            )

        user.last_login_at = datetime.now(timezone.utc)
        await session.commit()

    rate_limiter.reset(rate_key)
    token, expires_at = create_access_token(user=user, settings=settings)
    response.set_cookie(
        key=settings.auth_cookie_name,
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.auth_cookie_secure,
        max_age=settings.jwt_expire_minutes * 60,
        path="/",
    )
    # Only return access_token in JSON when explicitly requested by a native mobile client.
    # Web browsers never send X-Auth-Mode: bearer, preserving HttpOnly cookie isolation.
    include_bearer = request.headers.get("x-auth-mode", "").strip().lower() == "bearer"
    return AuthUserOut(
        username=user.username,
        expires_at=_iso_utc(expires_at),
        access_token=token if include_bearer else None,
    )


@router.post("/auth/logout", tags=["auth"])
async def logout(
    request: Request,
    response: Response,
) -> dict[str, str]:
    settings = request.app.state.settings
    if not is_allowed_origin(request.headers.get("origin"), settings):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Untrusted request origin",
        )
    try:
        admin = await get_current_admin(request)
    except HTTPException:
        admin = None

    if admin is not None and admin.id > 0:
        session_factory = request.app.state.db_session_factory
        async with session_factory() as session:
            db_user = (
                await session.execute(
                    select(AdminUser).where(AdminUser.id == admin.id)
                )
            ).scalar_one_or_none()
            if db_user is not None:
                db_user.token_version += 1
                await session.commit()
        ws_manager = getattr(request.app.state, "ws_manager", None)
        if ws_manager is not None:
            await ws_manager.disconnect_user(
                user_id=admin.id,
                code=4401,
                reason="Session logged out",
            )

    response.delete_cookie(
        key=settings.auth_cookie_name,
        path="/",
        httponly=True,
        samesite="lax",
        secure=settings.auth_cookie_secure,
    )
    return {"status": "logged_out"}


@router.get("/auth/me", response_model=AuthUserOut, tags=["auth"])
async def get_me(admin: AdminUser = Depends(get_current_admin)) -> AuthUserOut:
    return AuthUserOut(username=admin.username)


@router.get("/buses", response_model=list[BusMetadataOut], tags=["fleet"])
async def get_buses(
    request: Request,
    _admin: AdminUser = Depends(get_current_admin),
) -> list[BusMetadataOut]:
    session_factory = request.app.state.db_session_factory
    async with session_factory() as session:
        rows = (
            await session.execute(
                select(Bus.bus_id, Bus.registration, Bus.route_name, Device.device_id)
                .join(Device, Device.bus_id == Bus.bus_id)
                .where(Bus.is_active.is_(True), Device.is_active.is_(True))
                .order_by(Bus.bus_id.asc())
            )
        ).all()
    return [
        BusMetadataOut(
            bus_id=row.bus_id,
            registration=row.registration,
            route_name=row.route_name,
            device_id=row.device_id,
        )
        for row in rows
    ]


@router.get("/buses/{bus_id}", response_model=BusMetadataOut, tags=["fleet"])
async def get_bus(
    bus_id: str,
    request: Request,
    _admin: AdminUser = Depends(get_current_admin),
) -> BusMetadataOut:
    session_factory = request.app.state.db_session_factory
    async with session_factory() as session:
        row = (
            await session.execute(
                select(Bus.bus_id, Bus.registration, Bus.route_name, Device.device_id)
                .join(Device, Device.bus_id == Bus.bus_id)
                .where(Bus.bus_id == bus_id)
            )
        ).first()
    if row is None:
        raise HTTPException(status_code=404, detail=f"Bus {bus_id} not found")
    return BusMetadataOut(
        bus_id=row.bus_id,
        registration=row.registration,
        route_name=row.route_name,
        device_id=row.device_id,
    )


@router.get(
    "/positions/latest",
    response_model=LatestPositionsOut,
    tags=["telemetry"],
)
async def get_latest_positions(
    request: Request,
    _admin: AdminUser = Depends(get_current_admin),
) -> LatestPositionsOut:
    session_factory = request.app.state.db_session_factory
    async with session_factory() as session:
        rows = (
            await session.scalars(
                select(LatestPosition).order_by(LatestPosition.bus_id.asc())
            )
        ).all()
    return LatestPositionsOut(
        server_time=utc_now_iso(),
        positions=[
            PositionOut(
                schema_version=row.schema_version,
                bus_id=row.bus_id,
                device_id=row.device_id,
                sequence=row.sequence,
                latitude=row.latitude,
                longitude=row.longitude,
                speed_kmh=row.speed_kmh,
                heading_deg=row.heading_deg,
                gps_valid=row.gps_valid,
                fix_time=_iso_utc(row.fix_time),
                received_at=_iso_utc(row.received_at),
            )
            for row in rows
        ],
    )


async def ws_telemetry_handler(websocket: WebSocket) -> None:
    try:
        admin, exp_ts = await authenticate_websocket(websocket)
    except WebSocketOriginError:
        await websocket.close(code=4403)
        return
    except WebSocketAuthError:
        await websocket.close(code=4401)
        return

    ws_manager = websocket.app.state.ws_manager
    await websocket.accept()
    queue = ws_manager.register(
        websocket,
        user_id=admin.id if admin.id > 0 else None,
        expires_at_ts=exp_ts,
    )

    async def _writer() -> None:
        while True:
            msg = await queue.get()
            await websocket.send_json(msg)

    async def _reader() -> None:
        while True:
            message = await websocket.receive()
            if message.get("type") == "websocket.disconnect":
                break

    writer_task = asyncio.create_task(_writer())
    reader_task = asyncio.create_task(_reader())
    try:
        done, pending = await asyncio.wait(
            {writer_task, reader_task},
            return_when=asyncio.FIRST_COMPLETED,
        )
        for task in pending:
            task.cancel()
        if pending:
            await asyncio.gather(*pending, return_exceptions=True)
        for task in done:
            if task.cancelled():
                continue
            exc = task.exception()
            if exc is not None and not isinstance(exc, WebSocketDisconnect):
                raise exc
    except (WebSocketDisconnect, RuntimeError, asyncio.CancelledError):
        pass
    finally:
        for task in (writer_task, reader_task):
            if not task.done():
                task.cancel()
        await asyncio.gather(writer_task, reader_task, return_exceptions=True)
        ws_manager.unregister(websocket)
