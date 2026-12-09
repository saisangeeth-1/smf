from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys

from fastapi.testclient import TestClient

_SIM_DIR = str(Path(__file__).resolve().parents[1])
if _SIM_DIR not in sys.path:
    sys.path.insert(0, _SIM_DIR)

from app import create_app  # noqa: E402
from engine import FleetSimulator  # noqa: E402
from models import FaultConfig, utc_now_iso  # noqa: E402


def test_rejects_invalid_speed_heading_null_island_and_future_fix() -> None:
    sim = FleetSimulator(bus_count=1)
    base = datetime.now(timezone.utc) + timedelta(seconds=1)
    base_payload = {
        "schema_version": 1,
        "bus_id": "BUS_001",
        "device_id": "DEV_001",
        "sequence": 10,
        "latitude": 12.95,
        "longitude": 80.24,
        "speed_kmh": 35.0,
        "heading_deg": 180.0,
        "gps_valid": True,
        "fix_time": utc_now_iso(base),
        "received_at": utc_now_iso(base),
    }

    bad_cases = [
        ({**base_payload, "speed_kmh": -1.0}, "invalid_speed"),
        ({**base_payload, "speed_kmh": 201.0}, "invalid_speed"),
        ({**base_payload, "heading_deg": -0.1}, "invalid_heading"),
        ({**base_payload, "heading_deg": 360.1}, "invalid_heading"),
        ({**base_payload, "latitude": 0.0, "longitude": 0.0}, "null_island_coordinates"),
        (
            {
                **base_payload,
                "fix_time": utc_now_iso(base + timedelta(minutes=6)),
            },
            "future_fix_time",
        ),
    ]

    for payload, expected_err in bad_cases:
        ok, err = sim.ingest_reading(payload, now=base)
        assert ok is False
        assert err == expected_err


def test_sequence_reuse_ambiguity_with_newer_fix_time() -> None:
    """
    Documents the API-CONTRACT.md section 2 duplicate rule:
    device_id + sequence exact equality is treated as duplicate even if
    fix_time is strictly newer (e.g., reboot reusing sequence 1).
    """
    sim = FleetSimulator(bus_count=1)
    base = datetime.now(timezone.utc) + timedelta(seconds=1)
    first = {
        "schema_version": 1,
        "bus_id": "BUS_001",
        "device_id": "DEV_001",
        "sequence": 2,
        "latitude": 12.95,
        "longitude": 80.24,
        "speed_kmh": 30.0,
        "heading_deg": 90.0,
        "gps_valid": True,
        "fix_time": utc_now_iso(base),
        "received_at": utc_now_iso(base),
    }
    ok1, _ = sim.ingest_reading(first, now=base)
    assert ok1 is True

    reused_seq_newer_time = {
        **first,
        "latitude": 12.96,
        "fix_time": utc_now_iso(base + timedelta(seconds=10)),
        "received_at": utc_now_iso(base + timedelta(seconds=10)),
    }
    ok2, err2 = sim.ingest_reading(reused_seq_newer_time, now=base + timedelta(seconds=10))
    assert ok2 is False
    assert err2 == "duplicate_sequence"


def test_gps_invalid_then_recovery_and_silence_recovery() -> None:
    sim = FleetSimulator(bus_count=10)
    base = datetime.now(timezone.utc) + timedelta(seconds=1)

    sim.update_faults(FaultConfig(gps_failure=True, device_silence=True))
    # Step 20 seconds: BUS_004 has gps_valid=False; BUS_005 goes silent after tx 2
    for step_idx in range(400):
        t_mono = step_idx * 0.05
        sim.step(t_mono, now_utc=base + timedelta(seconds=t_mono))

    assert sim.latest_positions["BUS_004"].gps_valid is False
    bus4_lat_during_loss = sim.latest_positions["BUS_004"].latitude
    bus5_seq_while_silent = sim.latest_positions["BUS_005"].sequence

    # Disable faults and step past 5s -> both BUS_004 and BUS_005 recover
    sim.update_faults(FaultConfig())
    for step_idx in range(400, 520):
        t_mono = step_idx * 0.05
        sim.step(t_mono, now_utc=base + timedelta(seconds=t_mono))

    assert sim.latest_positions["BUS_004"].gps_valid is True
    assert sim.latest_positions["BUS_004"].latitude != bus4_lat_during_loss
    assert sim.latest_positions["BUS_005"].sequence > bus5_seq_while_silent


def test_sync_burst_120_and_feed_silence_and_ws_drop_endpoints() -> None:
    sim = FleetSimulator(bus_count=120)
    application = create_app(sim)

    with TestClient(application) as client:
        # Synchronized 120-bus burst
        burst = client.post("/sim/burst")
        assert burst.status_code == 200
        assert burst.json()["emitted"] == 120

        # feed_silence suppresses broadcasts without crashing health/REST
        cfg = client.post("/sim/config", json={"faults": {"feed_silence": True}})
        assert cfg.status_code == 200
        assert cfg.json()["faults"]["feed_silence"] is True
        assert client.get("/api/health").status_code == 200

        # Restore feed_silence and verify ws-drop endpoint
        cfg2 = client.post("/sim/config", json={"faults": {"feed_silence": False}})
        assert cfg2.status_code == 200
        drop_res = client.post("/sim/ws-drop")
        assert drop_res.status_code == 200
        assert drop_res.json()["dropped"] == 0
