from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys

from fastapi.testclient import TestClient
import pytest

_SIM_DIR = str(Path(__file__).resolve().parents[1])
if _SIM_DIR not in sys.path:
    sys.path.insert(0, _SIM_DIR)

from app import ConnectionManager, create_app  # noqa: E402
from engine import FleetSimulator  # noqa: E402
from models import FaultConfig, utc_now_iso  # noqa: E402


def test_default_120_buses_staggered_rate() -> None:
    sim = FleetSimulator()
    assert sim.bus_count == 120
    assert len(sim.buses) == 120
    assert len(sim.latest_positions) == 120

    # All faults disabled by default
    assert sim.faults == FaultConfig()

    # Stepping [0.0, 5.0) in 50ms increments should emit 120 readings (~24/s)
    total_emitted = 0
    first_second_emitted = 0
    base_utc = datetime.now(timezone.utc) + timedelta(seconds=1)
    for step_idx in range(100):
        t_mono = (step_idx + 1) * 0.05 - 0.01
        t_utc = base_utc + timedelta(seconds=t_mono)
        batch = sim.step(t_mono, now_utc=t_utc)
        total_emitted += len(batch)
        if t_mono < 1.0:
            first_second_emitted += len(batch)

    assert total_emitted == 120
    assert 20 <= first_second_emitted <= 28


@pytest.mark.parametrize("count", [1, 10, 30, 60, 120])
def test_supported_bus_counts(count: int) -> None:
    sim = FleetSimulator(bus_count=count)  # type: ignore[arg-type]
    assert len(sim.buses) == count
    assert len(sim.metadata) == count
    assert len(sim.latest_positions) == count


def test_rejects_unsupported_bus_count() -> None:
    with pytest.raises(ValueError):
        FleetSimulator(bus_count=25)  # type: ignore[arg-type]


def test_canonical_ingest_rules_and_sequence_reset() -> None:
    sim = FleetSimulator(bus_count=1)
    base = datetime.now(timezone.utc) + timedelta(seconds=1)

    valid = {
        "schema_version": 1,
        "bus_id": "BUS_001",
        "device_id": "DEV_001",
        "sequence": 10,
        "latitude": 12.95,
        "longitude": 80.24,
        "speed_kmh": 35.0,
        "heading_deg": 180.0,
        "gps_valid": True,
        "fix_time": utc_now_iso(base + timedelta(seconds=5)),
        "received_at": utc_now_iso(base + timedelta(seconds=5)),
    }
    ok, err = sim.ingest_reading(valid, now=base + timedelta(seconds=5))
    assert ok is True and err is None

    # Exact duplicate -> rejected
    ok_dup, err_dup = sim.ingest_reading(valid, now=base + timedelta(seconds=6))
    assert ok_dup is False and err_dup == "duplicate_sequence"

    # Older fix_time -> rejected
    older = {
        **valid,
        "sequence": 11,
        "fix_time": utc_now_iso(base + timedelta(seconds=2)),
    }
    ok_old, err_old = sim.ingest_reading(older, now=base + timedelta(seconds=6))
    assert ok_old is False and err_old == "out_of_order_fix_time"

    # Invalid coordinates -> rejected
    invalid = {
        **valid,
        "sequence": 12,
        "latitude": 999.0,
        "fix_time": utc_now_iso(base + timedelta(seconds=10)),
    }
    ok_inv, err_inv = sim.ingest_reading(invalid, now=base + timedelta(seconds=10))
    assert ok_inv is False and err_inv == "invalid_latitude"

    # Sequence reset to 1 with newer fix_time -> accepted
    reboot = {
        **valid,
        "sequence": 1,
        "fix_time": utc_now_iso(base + timedelta(seconds=15)),
        "received_at": utc_now_iso(base + timedelta(seconds=15)),
    }
    ok_reboot, err_reboot = sim.ingest_reading(reboot, now=base + timedelta(seconds=15))
    assert ok_reboot is True and err_reboot is None
    assert sim.latest_positions["BUS_001"].sequence == 1

    # gps_valid=False preserves stored coordinates
    gps_loss = {
        **reboot,
        "sequence": 2,
        "latitude": 13.5,
        "longitude": 80.9,
        "gps_valid": False,
        "fix_time": utc_now_iso(base + timedelta(seconds=20)),
        "received_at": utc_now_iso(base + timedelta(seconds=20)),
    }
    ok_gps, _ = sim.ingest_reading(gps_loss, now=base + timedelta(seconds=20))
    assert ok_gps is True
    stored = sim.latest_positions["BUS_001"]
    assert stored.gps_valid is False
    assert stored.latitude == 12.95
    assert stored.longitude == 80.24


def test_fault_scenarios_in_engine() -> None:
    sim = FleetSimulator(bus_count=10)
    sim.update_faults(
        FaultConfig(
            duplicate_packet=True,
            out_of_order_packet=True,
            invalid_coordinates=True,
            gps_failure=True,
            device_silence=True,
            sequence_reset=True,
        )
    )

    base = datetime.now(timezone.utc) + timedelta(seconds=1)
    # Run 4 full 5s cycles (20s)
    for step_idx in range(400):
        t_mono = step_idx * 0.05
        sim.step(t_mono, now_utc=base + timedelta(seconds=t_mono))

    assert sim.stats.rejected_duplicate >= 1
    assert sim.stats.rejected_out_of_order >= 1
    assert sim.stats.rejected_invalid >= 1
    assert sim.latest_positions["BUS_004"].gps_valid is False
    # BUS_005 silenced after tx 2 for 75s -> remains at earlier tx
    assert sim.buses["BUS_005"].silent_until_monotonic is not None


def test_rest_endpoints_and_snapshot_fault() -> None:
    sim = FleetSimulator(bus_count=10)
    application = create_app(sim)

    with TestClient(application) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["status"] == "ok"
        assert health.json()["bus_count"] == 10

        buses = client.get("/api/buses")
        assert buses.status_code == 200
        bus_list = buses.json()
        assert len(bus_list) == 10
        assert bus_list[0]["bus_id"] == "BUS_001"
        assert bus_list[0]["registration"] == "TN-09-SJ-0001"

        one_bus = client.get("/api/buses/BUS_001")
        assert one_bus.status_code == 200
        assert one_bus.json()["device_id"] == "DEV_001"

        missing = client.get("/api/buses/BUS_999")
        assert missing.status_code == 404

        latest = client.get("/api/positions/latest")
        assert latest.status_code == 200
        body = latest.json()
        assert "server_time" in body
        assert len(body["positions"]) == 10
        first = body["positions"][0]
        assert first["schema_version"] == 1
        assert "fix_time" in first
        assert "received_at" in first

        # Enable snapshot_failure fault
        cfg = client.post(
            "/sim/config",
            json={"faults": {"snapshot_failure": True}},
        )
        assert cfg.status_code == 200
        failed = client.get("/api/positions/latest")
        assert failed.status_code == 503


def test_websocket_multi_client_and_bounded_queue() -> None:
    sim = FleetSimulator(bus_count=10)
    application = create_app(sim)

    with TestClient(application) as client:
        with client.websocket_connect("/ws/telemetry") as ws1:
            with client.websocket_connect("/ws/telemetry") as ws2:
                msg1 = ws1.receive_json()
                msg2 = ws2.receive_json()
                assert msg1["type"] == "position"
                assert msg2["type"] == "position"
                assert msg1["data"]["schema_version"] == 1

    # Verify bounded queue drops oldest without raising when full
    manager = ConnectionManager(max_queue_size=2)
    fake_ws = object()
    q = manager.register(fake_ws)  # type: ignore[arg-type]
    manager.broadcast({"seq": 1})
    manager.broadcast({"seq": 2})
    manager.broadcast({"seq": 3})
    assert q.qsize() == 2
    assert q.get_nowait()["seq"] == 2
    assert q.get_nowait()["seq"] == 3


def test_websocket_client_count_cleanup_and_repeated_reconnects() -> None:
    sim = FleetSimulator(bus_count=10)
    application = create_app(sim)

    with TestClient(application) as client:
        assert client.get("/api/health").json()["ws_clients"] == 0

        # Repeated connect/disconnect cycles (simulating page refreshes / StrictMode)
        for _ in range(4):
            with client.websocket_connect("/ws/telemetry") as ws:
                msg = ws.receive_json()
                assert msg["type"] == "position"
                assert client.get("/api/health").json()["ws_clients"] == 1
            assert client.get("/api/health").json()["ws_clients"] == 0

        # Two concurrent clients -> 2 -> 1 -> 0
        with client.websocket_connect("/ws/telemetry") as ws1:
            ws1.receive_json()
            assert client.get("/api/health").json()["ws_clients"] == 1
            with client.websocket_connect("/ws/telemetry") as ws2:
                ws2.receive_json()
                assert client.get("/api/health").json()["ws_clients"] == 2
            assert client.get("/api/health").json()["ws_clients"] == 1

        assert client.get("/api/health").json()["ws_clients"] == 0
