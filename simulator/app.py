from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
import sys
import time
from typing import Any

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

# Ensure sibling imports (`models`, `engine`) work regardless of CWD
_SIM_DIR = str(Path(__file__).resolve().parent)
if _SIM_DIR not in sys.path:
    sys.path.insert(0, _SIM_DIR)

from engine import FleetSimulator  # noqa: E402
from models import (  # noqa: E402
    BusMetadata,
    LatestPositionsResponse,
    SimulatorConfigUpdate,
    utc_now_iso,
)

TICK_INTERVAL_SECONDS = 0.05  # 20 Hz tick for smooth ~24 readings/s at 120 buses
HEARTBEAT_INTERVAL_SECONDS = 10.0
WS_CLIENT_QUEUE_MAXSIZE = 256


class ConnectionManager:
    """Tracks active WebSocket clients with bounded per-client send queues."""

    def __init__(self, max_queue_size: int = WS_CLIENT_QUEUE_MAXSIZE) -> None:
        self._max_queue_size = max_queue_size
        self._clients: dict[WebSocket, asyncio.Queue[dict[str, Any]]] = {}

    @property
    def client_count(self) -> int:
        return len(self._clients)

    def register(self, websocket: WebSocket) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=self._max_queue_size)
        self._clients[websocket] = queue
        return queue

    def unregister(self, websocket: WebSocket) -> None:
        self._clients.pop(websocket, None)

    def broadcast(self, message: dict[str, Any]) -> None:
        for queue in list(self._clients.values()):
            if queue.full():
                try:
                    queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                queue.put_nowait(message)
            except asyncio.QueueFull:
                pass

    async def disconnect_all(self, code: int = 1011, reason: str = "Simulated WS drop") -> int:
        sockets = list(self._clients.keys())
        for ws in sockets:
            self.unregister(ws)
            try:
                await ws.close(code=code, reason=reason)
            except Exception:
                pass
        return len(sockets)


def create_app(simulator: FleetSimulator | None = None) -> FastAPI:
    sim = simulator or FleetSimulator(bus_count=120)
    manager = ConnectionManager()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        sim.set_bus_count(sim.bus_count, start_monotonic=time.monotonic())
        stop_event = asyncio.Event()

        async def _telemetry_loop() -> None:
            last_heartbeat = time.monotonic()
            while not stop_event.is_set():
                now_mono = time.monotonic()

                if sim.faults.ws_disconnection and manager.client_count > 0:
                    await manager.disconnect_all(code=1011, reason="Simulated ws_disconnection fault")

                if not sim.faults.feed_silence:
                    emitted = sim.step(now_mono)
                    for reading in emitted:
                        manager.broadcast({"type": "position", "data": reading})

                    if now_mono - last_heartbeat >= HEARTBEAT_INTERVAL_SECONDS:
                        last_heartbeat = now_mono
                        manager.broadcast({"type": "heartbeat", "server_time": utc_now_iso()})

                try:
                    await asyncio.wait_for(stop_event.wait(), timeout=TICK_INTERVAL_SECONDS)
                except asyncio.TimeoutError:
                    pass

        task = asyncio.create_task(_telemetry_loop())
        try:
            yield
        finally:
            stop_event.set()
            await task
            await manager.disconnect_all(code=1001, reason="Server shutting down")

    application = FastAPI(
        title="SJIT Smart Fleet Simulator",
        version="0.1.0",
        lifespan=lifespan,
    )
    application.state.simulator = sim
    application.state.ws_manager = manager

    application.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:4173",
            "http://127.0.0.1:4173",
        ],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.get("/api/health")
    async def get_health() -> dict[str, Any]:
        return {
            "status": "ok",
            "bus_count": sim.bus_count,
            "ws_clients": manager.client_count,
            "server_time": utc_now_iso(),
        }

    @application.get("/api/buses", response_model=list[BusMetadata])
    async def get_buses() -> list[BusMetadata]:
        return [sim.metadata[bus_id] for bus_id in sorted(sim.metadata.keys())]

    @application.get("/api/buses/{bus_id}", response_model=BusMetadata)
    async def get_bus(bus_id: str) -> BusMetadata:
        bus = sim.metadata.get(bus_id)
        if bus is None:
            raise HTTPException(status_code=404, detail=f"Bus {bus_id} not found")
        return bus

    @application.get("/api/positions/latest", response_model=LatestPositionsResponse)
    async def get_latest_positions() -> LatestPositionsResponse:
        if sim.faults.snapshot_delay_ms > 0:
            await asyncio.sleep(sim.faults.snapshot_delay_ms / 1000.0)
        if sim.faults.snapshot_failure:
            raise HTTPException(status_code=503, detail="Simulated snapshot failure")

        positions = [
            sim.latest_positions[bus_id]
            for bus_id in sorted(sim.latest_positions.keys())
        ]
        return LatestPositionsResponse(
            server_time=utc_now_iso(),
            positions=positions,
        )

    @application.websocket("/ws/telemetry")
    async def ws_telemetry(websocket: WebSocket) -> None:
        if sim.faults.ws_disconnection:
            await websocket.close(code=1011, reason="Simulated ws_disconnection fault")
            return

        await websocket.accept()
        queue = manager.register(websocket)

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
            for t in pending:
                t.cancel()
            if pending:
                await asyncio.gather(*pending, return_exceptions=True)
            for t in done:
                if t.cancelled():
                    continue
                exc = t.exception()
                if exc is not None and not isinstance(exc, WebSocketDisconnect):
                    raise exc
        except (WebSocketDisconnect, RuntimeError, asyncio.CancelledError):
            pass
        finally:
            for t in (writer_task, reader_task):
                if not t.done():
                    t.cancel()
            await asyncio.gather(writer_task, reader_task, return_exceptions=True)
            manager.unregister(websocket)

    @application.get("/sim/status")
    async def get_sim_status() -> dict[str, Any]:
        return {
            "bus_count": sim.bus_count,
            "ws_clients": manager.client_count,
            "faults": sim.faults.model_dump(),
            "stats": {
                "accepted": sim.stats.accepted,
                "rejected_invalid": sim.stats.rejected_invalid,
                "rejected_duplicate": sim.stats.rejected_duplicate,
                "rejected_out_of_order": sim.stats.rejected_out_of_order,
                "emitted_total": sim.stats.emitted_total,
            },
        }

    @application.post("/sim/config")
    async def update_sim_config(payload: SimulatorConfigUpdate) -> dict[str, Any]:
        if payload.bus_count is not None:
            sim.set_bus_count(payload.bus_count, start_monotonic=time.monotonic())
        if payload.faults is not None:
            sim.update_faults(payload.faults)
        return await get_sim_status()

    @application.post("/sim/ws-drop")
    async def drop_ws_clients() -> dict[str, int]:
        dropped = await manager.disconnect_all(code=1011, reason="Manual WS drop")
        return {"dropped": dropped}

    @application.post("/sim/burst")
    async def trigger_sync_burst() -> dict[str, int]:
        now_mono = time.monotonic()
        for bus in sim.buses.values():
            bus.next_emit_monotonic = now_mono
        emitted = sim.step(now_mono)
        for reading in emitted:
            manager.broadcast({"type": "position", "data": reading})
        return {"emitted": len(emitted)}

    return application


app = create_app()
