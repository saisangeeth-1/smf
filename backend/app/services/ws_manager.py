from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import time
from typing import Any

from fastapi import WebSocket

WS_CLIENT_QUEUE_MAXSIZE = 256
HEARTBEAT_INTERVAL_SECONDS = 10.0


def utc_now_iso() -> str:
    return (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


class WsConnectionManager:
    """Tracks active WebSocket dashboard clients with bounded per-client queues."""

    def __init__(self, max_queue_size: int = WS_CLIENT_QUEUE_MAXSIZE) -> None:
        self._max_queue_size = max_queue_size
        self._clients: dict[WebSocket, asyncio.Queue[dict[str, Any]]] = {}
        self._client_sessions: dict[WebSocket, tuple[int | None, float | None]] = {}
        self._dropped_frames = 0

    @property
    def client_count(self) -> int:
        return len(self._clients)

    @property
    def dropped_frames(self) -> int:
        return self._dropped_frames

    def register(
        self,
        websocket: WebSocket,
        user_id: int | None = None,
        expires_at_ts: float | None = None,
    ) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(
            maxsize=self._max_queue_size
        )
        self._clients[websocket] = queue
        self._client_sessions[websocket] = (user_id, expires_at_ts)
        return queue

    def unregister(self, websocket: WebSocket) -> None:
        self._clients.pop(websocket, None)
        self._client_sessions.pop(websocket, None)

    def broadcast_position(self, reading: dict[str, Any]) -> None:
        self.broadcast({"type": "position", "data": reading})

    def broadcast_heartbeat(self) -> None:
        self.broadcast({"type": "heartbeat", "server_time": utc_now_iso()})

    def broadcast(self, message: dict[str, Any]) -> None:
        for queue in list(self._clients.values()):
            if queue.full():
                try:
                    queue.get_nowait()
                    self._dropped_frames += 1
                except asyncio.QueueEmpty:
                    pass
            try:
                queue.put_nowait(message)
            except asyncio.QueueFull:
                self._dropped_frames += 1

    async def disconnect_user(
        self,
        user_id: int,
        code: int = 4401,
        reason: str = "Session revoked",
    ) -> int:
        targets = [
            ws
            for ws, (uid, _exp) in list(self._client_sessions.items())
            if uid == user_id
        ]
        for ws in targets:
            self.unregister(ws)
            try:
                await ws.close(code=code, reason=reason)
            except Exception:
                pass
        return len(targets)

    async def disconnect_expired(
        self,
        now_ts: float | None = None,
        code: int = 4401,
        reason: str = "Session expired",
    ) -> int:
        current = now_ts if now_ts is not None else time.time()
        targets = [
            ws
            for ws, (_uid, exp) in list(self._client_sessions.items())
            if exp is not None and exp <= current
        ]
        for ws in targets:
            self.unregister(ws)
            try:
                await ws.close(code=code, reason=reason)
            except Exception:
                pass
        return len(targets)

    async def disconnect_all(
        self, code: int = 1001, reason: str = "Server shutting down"
    ) -> int:
        sockets = list(self._clients.keys())
        for ws in sockets:
            self.unregister(ws)
            try:
                await ws.close(code=code, reason=reason)
            except Exception:
                pass
        return len(sockets)
