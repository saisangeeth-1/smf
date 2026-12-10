from __future__ import annotations

import sys
from pathlib import Path

_BRIDGE_DIR = str(Path(__file__).resolve().parent)
if _BRIDGE_DIR not in sys.path:
    sys.path.insert(0, _BRIDGE_DIR)

from serial_mqtt_bridge import (  # noqa: E402
    extract_topic_bus_id,
    parse_mqtt_pub_line,
    validate_telemetry_payload,
)


def _valid_payload(**overrides: object) -> dict:
    base = {
        "schema_version": 1,
        "bus_id": "BUS_001",
        "device_id": "DEV_001",
        "sequence": 1,
        "latitude": 13.0827,
        "longitude": 80.2707,
        "speed_kmh": 32.5,
        "heading_deg": 167.0,
        "gps_valid": True,
        "fix_time": "2026-12-10T09:30:00Z",
        "satellites": 8,
        "hdop": 1.1,
    }
    base.update(overrides)
    return base


def test_parse_mqtt_pub_line() -> None:
    line = 'MQTT_PUB sjit/fleet/BUS_001/telemetry {"schema_version":1,"bus_id":"BUS_001"}'
    parsed = parse_mqtt_pub_line(line)
    assert parsed is not None
    topic, payload = parsed
    assert topic == "sjit/fleet/BUS_001/telemetry"
    assert payload["bus_id"] == "BUS_001"
    assert parse_mqtt_pub_line("TICK: no GPS fix") is None


def test_extract_topic_bus_id() -> None:
    assert extract_topic_bus_id("sjit/fleet/BUS_001/telemetry") == "BUS_001"
    assert extract_topic_bus_id("sjit/fleet/BUS_001/other") is None
    assert extract_topic_bus_id("other/BUS_001/telemetry") is None


def test_validate_telemetry_payload_accepts_valid_and_gps_loss() -> None:
    assert validate_telemetry_payload("sjit/fleet/BUS_001/telemetry", _valid_payload()) is None
    assert (
        validate_telemetry_payload(
            "sjit/fleet/BUS_001/telemetry",
            _valid_payload(gps_valid=False, speed_kmh=0.0),
        )
        is None
    )


def test_validate_telemetry_payload_rejects_defects() -> None:
    assert (
        validate_telemetry_payload("sjit/fleet/BUS_002/telemetry", _valid_payload())
        == "topic_bus_mismatch:BUS_002!=BUS_001"
    )
    assert (
        validate_telemetry_payload(
            "sjit/fleet/BUS_001/telemetry",
            _valid_payload(latitude=0.0, longitude=0.0),
        )
        == "invalid_coordinates"
    )
    assert (
        validate_telemetry_payload(
            "sjit/fleet/BUS_001/telemetry",
            _valid_payload(speed_kmh=250.0),
        )
        == "invalid_kinematics"
    )
    assert (
        validate_telemetry_payload(
            "sjit/fleet/BUS_001/telemetry",
            _valid_payload(schema_version=2),
        )
        == "unsupported_schema_version:2"
    )
