from __future__ import annotations

import json
import sys
from pathlib import Path
from unittest.mock import MagicMock

import pytest

_BRIDGE_DIR = str(Path(__file__).resolve().parent)
if _BRIDGE_DIR not in sys.path:
    sys.path.insert(0, _BRIDGE_DIR)

import serial_mqtt_bridge as bridge  # noqa: E402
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


@pytest.mark.parametrize(
    ("dry_run", "published", "serial_ack"),
    [(False, True, b"BRIDGE_ACK 1\n"), (False, False, None), (True, False, None)],
)
def test_serial_ack_requires_broker_puback(
    monkeypatch: pytest.MonkeyPatch, dry_run: bool, published: bool, serial_ack: bytes | None
) -> None:
    argv = ["serial_mqtt_bridge.py"]
    if dry_run:
        argv.append("--dry-run")
    monkeypatch.setattr(sys, "argv", argv)
    monkeypatch.setattr(bridge.time, "sleep", lambda _delay: None)

    serial_port = MagicMock()
    serial_port.__enter__.return_value = serial_port
    packet = 'MQTT_PUB sjit/fleet/BUS_001/telemetry ' + json.dumps(_valid_payload())
    serial_port.readline.side_effect = [packet.encode(), KeyboardInterrupt]
    monkeypatch.setattr(bridge.serial, "Serial", lambda *_args, **_kwargs: serial_port)

    mqtt_client = MagicMock()
    mqtt_client.loop_start.side_effect = lambda: mqtt_client.on_connect(None, None, None, 0, None)
    mqtt_client.publish.return_value.rc = bridge.mqtt.MQTT_ERR_SUCCESS
    mqtt_client.publish.return_value.is_published.return_value = published
    client_factory = MagicMock(return_value=mqtt_client)
    monkeypatch.setattr(bridge.mqtt, "Client", client_factory)

    assert bridge.main() == 0
    if dry_run:
        client_factory.assert_not_called()
    if serial_ack:
        serial_port.write.assert_called_once_with(serial_ack)
    else:
        serial_port.write.assert_not_called()
