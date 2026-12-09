from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import sys
import time

import paho.mqtt.client as mqtt

_SIM_DIR = str(Path(__file__).resolve().parent)
if _SIM_DIR not in sys.path:
    sys.path.insert(0, _SIM_DIR)

from engine import FleetSimulator  # noqa: E402
from models import FaultConfig, VALID_BUS_COUNTS  # noqa: E402


def build_device_payload(reading: dict[str, object]) -> dict[str, object]:
    """Strip server-added `received_at` so MQTT payload matches device -> backend contract."""
    return {k: v for k, v in reading.items() if k != "received_at"}


def run_publisher(
    bus_count: int = 120,
    host: str = "127.0.0.1",
    port: int = 1883,
    username: str = "sjit_sim",
    password: str = "sjit_sim_dev",
    topic_prefix: str = "sjit/fleet",
    duration_s: float = 0.0,
    inject_faults: bool = False,
) -> dict[str, int | float]:
    if bus_count not in VALID_BUS_COUNTS:
        raise ValueError(f"bus_count must be one of {VALID_BUS_COUNTS}")

    sim = FleetSimulator(bus_count=bus_count)  # type: ignore[arg-type]
    if inject_faults:
        sim.update_faults(
            FaultConfig(
                duplicate_packet=True,
                invalid_coordinates=True,
                gps_failure=True,
            )
        )

    connected_flag = {"ok": False}

    def on_connect(
        _client: mqtt.Client,
        _userdata: object,
        _flags: mqtt.ConnectFlags,
        reason_code: mqtt.ReasonCode,
        _properties: mqtt.Properties | None,
    ) -> None:
        connected_flag["ok"] = reason_code == 0
        print(f"mqtt_publisher_connect reason={reason_code}")

    client = mqtt.Client(
        callback_api_version=mqtt.CallbackAPIVersion.VERSION2,
        client_id="sjit-dev-mqtt-publisher",
        protocol=mqtt.MQTTv311,
    )
    client.username_pw_set(username, password)
    client.on_connect = on_connect
    client.connect(host, port, keepalive=60)
    client.loop_start()

    # Wait briefly for CONNACK
    wait_start = time.monotonic()
    while not connected_flag["ok"] and time.monotonic() - wait_start < 5.0:
        time.sleep(0.05)

    prefix = topic_prefix.strip("/")
    t0 = time.monotonic()
    sim.set_bus_count(bus_count, start_monotonic=t0)

    published = 0
    try:
        while True:
            now_mono = time.monotonic()
            if duration_s > 0 and (now_mono - t0) >= duration_s:
                break

            batch = sim.step(now_mono, now_utc=datetime.now(timezone.utc))
            for item in batch:
                payload = build_device_payload(item)
                topic = f"{prefix}/{item['bus_id']}/telemetry"
                info = client.publish(topic, json.dumps(payload), qos=1)
                if info.rc == mqtt.MQTT_ERR_SUCCESS:
                    published += 1

            time.sleep(0.05)
    except KeyboardInterrupt:
        pass
    finally:
        elapsed = max(0.001, time.monotonic() - t0)
        client.loop_stop()
        client.disconnect()

    summary = {
        "buses": bus_count,
        "duration_s": round(elapsed, 2),
        "published": published,
        "rate_per_sec": round(published / elapsed, 2),
    }
    print(f"mqtt_publisher_summary {json.dumps(summary)}")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(
        description="SJIT Smart Fleet standalone MQTT telemetry publisher"
    )
    parser.add_argument(
        "--buses",
        type=int,
        default=120,
        choices=VALID_BUS_COUNTS,
        help="Number of simulated buses (1, 10, 30, 60, or 120)",
    )
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=1883)
    parser.add_argument("--username", default="sjit_sim")
    parser.add_argument("--password", default="sjit_sim_dev")
    parser.add_argument("--topic-prefix", default="sjit/fleet")
    parser.add_argument(
        "--duration",
        type=float,
        default=0.0,
        help="Optional run duration in seconds (0 = run until Ctrl+C)",
    )
    parser.add_argument(
        "--inject-faults",
        action="store_true",
        help="Periodically inject duplicate, invalid coordinate, and gps_valid=false packets",
    )
    args = parser.parse_args()

    run_publisher(
        bus_count=args.buses,
        host=args.host,
        port=args.port,
        username=args.username,
        password=args.password,
        topic_prefix=args.topic_prefix,
        duration_s=args.duration,
        inject_faults=args.inject_faults,
    )


if __name__ == "__main__":
    main()
