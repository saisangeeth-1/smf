from __future__ import annotations

import asyncio
from datetime import datetime, timezone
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
        self._dropped_frames = 0

    @property
    def client_count(self) -> int:
        return len(self._clients)

    @property
    def dropped_frames(self) -> int:
        return self._dropped_frames

    def register(self, websocket: WebSocket) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(
            maxsize=self._max_queue_size
        )
        self._clients[websocket] = queue
        return queue

    def unregister(self, websocket: WebSocket) -> None:
        self._clients.pop(websocket, None)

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
