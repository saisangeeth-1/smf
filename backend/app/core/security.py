from __future__ import annotations

import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from fastapi import HTTPException, Request, WebSocket, status
from sqlalchemy import select

from app.core.config import Settings
from app.models.fleet import AdminUser

_password_hasher = PasswordHasher()


class WebSocketAuthError(Exception):
    """Raised when a WebSocket connection fails authentication."""


def hash_password(password: str) -> str:
    """Hash a plaintext password using Argon2id."""
    if len(password) < 8:
        raise ValueError("Password must be at least 8 characters long.")
    return _password_hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    """Verify a plaintext password against an Argon2id hash."""
    if not password or not password_hash:
        return False
    try:
        return _password_hasher.verify(password_hash, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def create_access_token(
    *,
    user: AdminUser,
    settings: Settings,
) -> tuple[str, datetime]:
    """Create a signed JWT session token with token_version for revocation."""
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=settings.jwt_expire_minutes)
    payload: dict[str, Any] = {
        "sub": str(user.id),
        "username": user.username,
        "tv": user.token_version,
        "jti": uuid.uuid4().hex,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
    }
    token = jwt.encode(payload, settings.jwt_secret_key, algorithm="HS256")
    return token, expires_at


def decode_access_token(token: str, settings: Settings) -> dict[str, Any]:
    """Decode and validate a JWT access token."""
    return jwt.decode(
        token,
        settings.jwt_secret_key,
        algorithms=["HS256"],
        options={"require": ["sub", "username", "tv", "exp", "iat"]},
    )


class LoginRateLimiter:
    """Sliding-window in-memory rate limiter for failed login attempts."""

    def __init__(self, max_attempts: int = 5, window_s: int = 60) -> None:
        self._max_attempts = max_attempts
        self._window_s = window_s
        self._attempts: dict[str, deque[float]] = defaultdict(deque)

    def _prune(self, key: str, now: float) -> deque[float]:
        bucket = self._attempts[key]
        cutoff = now - self._window_s
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()
        if not bucket:
            self._attempts.pop(key, None)
        return bucket

    def is_limited(self, key: str) -> bool:
        now = time.monotonic()
        bucket = self._prune(key, now)
        return len(bucket) >= self._max_attempts

    def record_failure(self, key: str) -> None:
        now = time.monotonic()
        bucket = self._prune(key, now)
        bucket.append(now)
        self._attempts[key] = bucket

    def reset(self, key: str) -> None:
        self._attempts.pop(key, None)


def _extract_token_from_headers_or_cookies(
    *,
    cookie_value: str | None,
    authorization_header: str | None,
) -> str | None:
    if cookie_value:
        return cookie_value.strip()
    if authorization_header:
        parts = authorization_header.strip().split(" ", 1)
        if len(parts) == 2 and parts[0].lower() == "bearer" and parts[1].strip():
            return parts[1].strip()
    return None


async def _resolve_admin_from_token(
    token: str | None,
    settings: Settings,
    session_factory: Any,
) -> tuple[AdminUser, dict[str, Any]] | None:
    if not token:
        return None
    try:
        payload = decode_access_token(token, settings)
        user_id = int(payload["sub"])
        token_version = int(payload["tv"])
    except (jwt.PyJWTError, ValueError, KeyError, TypeError):
        return None

    async with session_factory() as session:
        user = (
            await session.execute(
                select(AdminUser).where(AdminUser.id == user_id)
            )
        ).scalar_one_or_none()
        if user is None or not user.is_active or user.token_version != token_version:
            return None
        return user, payload


async def get_current_admin(request: Request) -> AdminUser:
    """FastAPI dependency enforcing authenticated admin access."""
    settings: Settings = request.app.state.settings
    if not settings.require_auth:
        return AdminUser(
            id=0,
            username="dev-bypass",
            password_hash="",
            is_active=True,
            token_version=0,
        )

    token = _extract_token_from_headers_or_cookies(
        cookie_value=request.cookies.get(settings.auth_cookie_name),
        authorization_header=request.headers.get("authorization"),
    )
    resolved = await _resolve_admin_from_token(
        token,
        settings,
        request.app.state.db_session_factory,
    )
    if resolved is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return resolved[0]


def is_allowed_origin(origin: str | None, settings: Settings) -> bool:
    """Validate an Origin header against configured allowed_origins when present."""
    if not origin:
        return True
    normalized = origin.strip().rstrip("/")
    allowed = {o.strip().rstrip("/") for o in settings.allowed_origins if o.strip()}
    return normalized in allowed


class WebSocketOriginError(WebSocketAuthError):
    """The origin is outside the configured allowlist."""


async def authenticate_websocket(websocket: WebSocket) -> tuple[AdminUser, float | None]:
    """Validate WebSocket origin and session via HttpOnly cookie or Authorization header."""
    settings: Settings = websocket.app.state.settings
    if not is_allowed_origin(websocket.headers.get("origin"), settings):
        raise WebSocketOriginError("Untrusted WebSocket origin")

    if not settings.require_auth:
        return (
            AdminUser(
                id=0,
                username="dev-bypass",
                password_hash="",
                is_active=True,
                token_version=0,
            ),
            None,
        )

    token = _extract_token_from_headers_or_cookies(
        cookie_value=websocket.cookies.get(settings.auth_cookie_name),
        authorization_header=websocket.headers.get("authorization"),
    )
    resolved = await _resolve_admin_from_token(
        token,
        settings,
        websocket.app.state.db_session_factory,
    )
    if resolved is None:
        raise WebSocketAuthError("WebSocket authentication required")
    user, payload = resolved
    exp_raw = payload.get("exp")
    exp_ts = float(exp_raw) if exp_raw is not None else None
    return user, exp_ts
