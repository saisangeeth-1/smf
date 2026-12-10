"""
USB Serial -> MQTT Bridge for SmartFleet_Embedded (Arduino UNO without SIM).

Reads `MQTT_PUB <topic> <json>` lines emitted by the Arduino UNO over USB
Serial (DEBUG_MODE 1, TEST_MODE 0, 115200 baud), validates the canonical
telemetry contract, and publishes them with QoS 1 to the smf-main Eclipse
Mosquitto broker.

Stages logged per reading (never logging credentials):
  1. serial_rx           - raw MQTT_PUB line received from USB serial
  2. validated           - topic, bus_id match, and payload schema validated
  3. mqtt_pub_req        - queued/sent to Paho MQTT client (QoS 1)
  4. mqtt_broker_puback  - broker PUBACK received (note: broker receipt != DB commit)

Sends `BRIDGE_ACK <sequence>\\n` or `BRIDGE_NACK <sequence>\\n` back over
serial so the Arduino LCD/LED reflects actual broker acknowledgment.

Usage:
    python serial_mqtt_bridge.py --port COM5 --host 127.0.0.1 --mqtt-port 1883
"""
from __future__ import annotations

import argparse
from collections import deque
from dataclasses import dataclass
import json
import math
import os
import re
import sys
import threading
import time
from typing import Any

import paho.mqtt.client as mqtt
import serial

TOPIC_PATTERN = re.compile(r"^([^/]+/[^/]+)/([^/]+)/telemetry$")
REQUIRED_FIELDS = (
    "schema_version",
    "bus_id",
    "device_id",
    "sequence",
    "latitude",
    "longitude",
    "speed_kmh",
    "heading_deg",
    "gps_valid",
    "fix_time",
)


@dataclass
class PendingPublish:
    topic: str
    encoded: str
    sequence: int
    attempts: int = 0


def extract_topic_bus_id(topic: str, prefix: str = "sjit/fleet") -> str | None:
    clean_prefix = prefix.strip("/")
    parts = topic.strip("/").split("/")
    prefix_parts = clean_prefix.split("/") if clean_prefix else []
    if len(parts) != len(prefix_parts) + 2:
        return None
    if parts[: len(prefix_parts)] != prefix_parts:
        return None
    if parts[-1] != "telemetry" or not parts[-2]:
        return None
    return parts[-2]


def validate_telemetry_payload(
    topic: str,
    payload: dict[str, Any],
    topic_prefix: str = "sjit/fleet",
) -> str | None:
    """Return None if valid, or a short rejection reason string."""
    topic_bus = extract_topic_bus_id(topic, topic_prefix)
    if topic_bus is None:
        return f"invalid_topic:{topic}"

    for field in REQUIRED_FIELDS:
        if field not in payload:
            return f"missing_field:{field}"

    if payload["schema_version"] != 1:
        return f"unsupported_schema_version:{payload['schema_version']}"

    bus_id = payload["bus_id"]
    device_id = payload["device_id"]
    if not isinstance(bus_id, str) or not bus_id.strip():
        return "invalid_bus_id"
    if not isinstance(device_id, str) or not device_id.strip():
        return "invalid_device_id"
    if bus_id != topic_bus:
        return f"topic_bus_mismatch:{topic_bus}!={bus_id}"

    seq = payload["sequence"]
    if isinstance(seq, bool) or not isinstance(seq, int) or seq < 0:
        return "invalid_sequence"

    if not isinstance(payload["gps_valid"], bool):
        return "invalid_gps_valid"

    lat = payload["latitude"]
    lon = payload["longitude"]
    if (
        isinstance(lat, bool)
        or isinstance(lon, bool)
        or not isinstance(lat, (int, float))
        or not isinstance(lon, (int, float))
        or not math.isfinite(lat)
        or not math.isfinite(lon)
        or not (-90.0 <= lat <= 90.0)
        or not (-180.0 <= lon <= 180.0)
        or (lat == 0.0 and lon == 0.0)
    ):
        return "invalid_coordinates"

    speed = payload["speed_kmh"]
    heading = payload["heading_deg"]
    if (
        isinstance(speed, bool)
        or isinstance(heading, bool)
        or not isinstance(speed, (int, float))
        or not isinstance(heading, (int, float))
        or not math.isfinite(speed)
        or not math.isfinite(heading)
        or not (0.0 <= speed <= 200.0)
        or not (0.0 <= heading <= 360.0)
    ):
        return "invalid_kinematics"

    fix_time = payload["fix_time"]
    if not isinstance(fix_time, str) or not fix_time.strip():
        return "invalid_fix_time"

    return None


def parse_mqtt_pub_line(line: str) -> tuple[str, dict[str, Any]] | None:
    """Parse `MQTT_PUB <topic> <json>` and return (topic, payload_dict) or None."""
    stripped = line.strip()
    if not stripped.startswith("MQTT_PUB "):
        return None
    parts = stripped.split(" ", 2)
    if len(parts) != 3:
        return None
    topic, raw_json = parts[1].strip(), parts[2].strip()
    if not topic or not raw_json:
        return None
    payload = json.loads(raw_json)
    if not isinstance(payload, dict):
        return None
    return topic, payload


def _send_serial_ack(ser: serial.Serial | None, kind: str, seq: int | None) -> None:
    if ser is None or seq is None:
        return
    try:
        ser.write(f"{kind} {seq}\n".encode("ascii"))
    except serial.SerialException:
        pass


def main() -> int:
    parser = argparse.ArgumentParser(description="SmartFleet USB Serial to MQTT bridge")
    parser.add_argument("--port", default=os.getenv("SMF_SERIAL_PORT", "COM5"), help="Arduino COM port")
    parser.add_argument("--baud", type=int, default=int(os.getenv("SMF_SERIAL_BAUD", "115200")), help="USB serial baud rate")
    parser.add_argument("--host", default=os.getenv("SMF_MQTT_HOST", "127.0.0.1"), help="MQTT broker host")
    parser.add_argument("--mqtt-port", type=int, default=int(os.getenv("SMF_MQTT_PORT", "1883")), help="MQTT broker port")
    parser.add_argument("--username", default=os.getenv("SMF_MQTT_USER", "sjit_sim"), help="MQTT username")
    parser.add_argument("--password", default=os.getenv("SMF_MQTT_PASSWORD", "sjit_sim_dev"), help="MQTT password")
    parser.add_argument("--topic-prefix", default="sjit/fleet", help="MQTT topic prefix")
    parser.add_argument("--max-buffer", type=int, default=200, help="Bounded retry buffer capacity")
    parser.add_argument("--tls", action="store_true", help="Enable TLS (port 8883)")
    parser.add_argument("--ca-certs", default="", help="Path to CA cert when --tls is set")
    parser.add_argument("--dry-run", action="store_true", help="Validate serial JSON without connecting to MQTT")
    args = parser.parse_args()

    connected_event = threading.Event()
    client: mqtt.Client | None = None

    if not args.dry_run:
        client = mqtt.Client(
            callback_api_version=mqtt.CallbackAPIVersion.VERSION2,
            client_id="sf-usb-serial-bridge",
            protocol=mqtt.MQTTv311,
        )
        if args.username:
            client.username_pw_set(args.username, args.password)
        if args.tls:
            client.tls_set(ca_certs=args.ca_certs.strip() or None)
        client.reconnect_delay_set(min_delay=1, max_delay=30)

        def on_connect(_c: mqtt.Client, _u: object, _f: object, rc: mqtt.ReasonCode, _p: object) -> None:
            if rc == 0:
                connected_event.set()
                print(f"[bridge] mqtt_connected host={args.host}:{args.mqtt_port}")
            else:
                connected_event.clear()
                print(f"[bridge] mqtt_connect_rejected rc={rc}")

        def on_disconnect(_c: mqtt.Client, _u: object, _f: object, rc: mqtt.ReasonCode, _p: object) -> None:
            connected_event.clear()
            print(f"[bridge] mqtt_disconnected rc={rc}")

        client.on_connect = on_connect
        client.on_disconnect = on_disconnect
        client.connect_async(args.host, args.mqtt_port, keepalive=60)
        client.loop_start()
        print(f"[bridge] connecting to MQTT broker {args.host}:{args.mqtt_port} (tls={args.tls})")

    retry_queue: deque[PendingPublish] = deque(maxlen=max(1, args.max_buffer))

    def flush_queue(ser: serial.Serial | None) -> None:
        if client is None or not connected_event.is_set():
            return
        while retry_queue:
            item = retry_queue[0]
            try:
                print(f"[bridge] mqtt_pub_req topic={item.topic} seq={item.sequence} attempt={item.attempts + 1}")
                info = client.publish(item.topic, item.encoded, qos=1)
                info.wait_for_publish(timeout=5.0)
                if info.rc == mqtt.MQTT_ERR_SUCCESS:
                    print(f"[bridge] mqtt_broker_puback qos=1 topic={item.topic} seq={item.sequence}")
                    retry_queue.popleft()
                    _send_serial_ack(ser, "BRIDGE_ACK", item.sequence)
                else:
                    item.attempts += 1
                    print(f"[bridge] mqtt_pub_failed topic={item.topic} seq={item.sequence} rc={info.rc}")
                    break
            except Exception as exc:
                item.attempts += 1
                print(f"[bridge] mqtt_pub_error topic={item.topic} seq={item.sequence} err={exc}")
                break

    print(f"[bridge] opening serial {args.port} @ {args.baud} baud...")
    try:
        with serial.Serial(args.port, args.baud, timeout=0.5) as ser:
            time.sleep(0.2)
            while True:
                flush_queue(ser)
                raw = ser.readline()
                if not raw:
                    continue
                line = raw.decode("utf-8", errors="replace").strip()
                if not line:
                    continue
                try:
                    parsed = parse_mqtt_pub_line(line)
                except json.JSONDecodeError as exc:
                    print(f"[bridge] rejected_json err={exc} line={line[:120]}")
                    continue

                if parsed is None:
                    print(f"[arduino] {line}")
                    continue

                topic, payload = parsed
                seq = payload.get("sequence") if isinstance(payload.get("sequence"), int) else None
                print(f"[bridge] serial_rx topic={topic} seq={seq}")

                err = validate_telemetry_payload(topic, payload, args.topic_prefix)
                if err is not None:
                    print(f"[bridge] rejected_payload reason={err} seq={seq}")
                    _send_serial_ack(ser, "BRIDGE_NACK", seq)
                    continue

                encoded = json.dumps(payload, separators=(",", ":"))
                print(f"[bridge] validated topic={topic} seq={seq} gps_valid={payload['gps_valid']}")

                if args.dry_run:
                    print(f"[bridge-dry-run] topic={topic} payload={encoded}")
                    _send_serial_ack(ser, "BRIDGE_ACK", seq)
                else:
                    if len(retry_queue) == retry_queue.maxlen:
                        dropped = retry_queue.popleft()
                        print(f"[bridge] buffer_full_dropped seq={dropped.sequence}")
                        _send_serial_ack(ser, "BRIDGE_NACK", dropped.sequence)
                    retry_queue.append(PendingPublish(topic=topic, encoded=encoded, sequence=payload["sequence"]))
                    flush_queue(ser)
    except KeyboardInterrupt:
        print("\n[bridge] stopped by user")
    finally:
        if client is not None:
            client.loop_stop()
            client.disconnect()
    return 0


if __name__ == "__main__":
    sys.exit(main())
