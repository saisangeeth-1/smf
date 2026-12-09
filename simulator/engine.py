from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
import math
import random
from typing import Any

from models import (
    BusCountOption,
    BusMetadata,
    FaultConfig,
    TelemetryReading,
    VALID_BUS_COUNTS,
    parse_iso_datetime,
    utc_now_iso,
    validate_telemetry_payload,
)

REPORT_INTERVAL_SECONDS = 5.0
SILENCE_DURATION_SECONDS = 75.0

DEMO_ROUTES: tuple[dict[str, Any], ...] = (
    {
        "id": "ROUTE_1",
        "name": "OMR Express",
        "waypoints": (
            (13.0063, 80.2476),
            (12.9852, 80.2528),
            (12.9617, 80.2448),
            (12.9365, 80.2367),
            (12.9114, 80.2292),
            (12.8998, 80.2279),
            (12.8705, 80.2257),
            (12.8998, 80.2279),
            (12.9365, 80.2367),
            (12.9852, 80.2528),
        ),
    },
    {
        "id": "ROUTE_2",
        "name": "Velachery - Sholinganallur",
        "waypoints": (
            (12.9791, 80.2185),
            (12.9522, 80.2054),
            (12.9278, 80.1972),
            (12.9082, 80.2098),
            (12.8954, 80.2215),
            (12.8742, 80.2248),
            (12.9082, 80.2098),
            (12.9278, 80.1972),
            (12.9522, 80.2054),
        ),
    },
)


def _compute_bearing(lat1_deg: float, lon1_deg: float, lat2_deg: float, lon2_deg: float) -> float:
    lat1 = math.radians(lat1_deg)
    lat2 = math.radians(lat2_deg)
    d_lon = math.radians(lon2_deg - lon1_deg)
    y = math.sin(d_lon) * math.cos(lat2)
    x = math.cos(lat1) * math.sin(lat2) - math.sin(lat1) * math.cos(lat2) * math.cos(d_lon)
    bearing = (math.degrees(math.atan2(y, x)) + 360.0) % 360.0
    return round(bearing, 1)


def _interpolate(p1: tuple[float, float], p2: tuple[float, float], t: float) -> tuple[float, float]:
    return (p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t)


@dataclass
class SimulatedBusState:
    bus_id: str
    device_id: str
    registration: str
    route_index: int
    route_name: str
    segment_index: int
    segment_progress: float
    sequence: int
    speed_kmh: float
    latitude: float
    longitude: float
    heading_deg: float
    next_emit_monotonic: float
    tx_count: int = 0
    silent_until_monotonic: float | None = None
    last_emitted_payload: dict[str, Any] | None = None


@dataclass
class IngestStats:
    accepted: int = 0
    rejected_invalid: int = 0
    rejected_duplicate: int = 0
    rejected_out_of_order: int = 0
    emitted_total: int = 0


@dataclass
class FleetSimulator:
    bus_count: BusCountOption = 120
    faults: FaultConfig = field(default_factory=FaultConfig)
    buses: dict[str, SimulatedBusState] = field(default_factory=dict)
    metadata: dict[str, BusMetadata] = field(default_factory=dict)
    latest_positions: dict[str, TelemetryReading] = field(default_factory=dict)
    stats: IngestStats = field(default_factory=IngestStats)

    def __post_init__(self) -> None:
        self.set_bus_count(self.bus_count, start_monotonic=0.0)

    def set_bus_count(self, bus_count: int, start_monotonic: float = 0.0) -> None:
        if bus_count not in VALID_BUS_COUNTS:
            raise ValueError(f"Unsupported bus_count={bus_count}. Expected one of {VALID_BUS_COUNTS}")

        self.bus_count = bus_count  # type: ignore[assignment]
        new_buses: dict[str, SimulatedBusState] = {}
        new_metadata: dict[str, BusMetadata] = {}
        new_positions: dict[str, TelemetryReading] = {}

        now_iso = utc_now_iso()
        for idx in range(bus_count):
            bus_num = f"{idx + 1:03d}"
            bus_id = f"BUS_{bus_num}"
            device_id = f"DEV_{bus_num}"
            registration = f"TN-09-SJ-{idx + 1:04d}"
            route_index = idx % len(DEMO_ROUTES)
            route = DEMO_ROUTES[route_index]
            waypoints = route["waypoints"]

            if bus_id in self.buses:
                state = self.buses[bus_id]
                # Re-stagger phase cleanly so fleet changes remain ~bus_count/5 readings/sec
                state.next_emit_monotonic = start_monotonic + (idx / bus_count) * REPORT_INTERVAL_SECONDS
            else:
                bus_on_route_idx = idx // len(DEMO_ROUTES)
                per_route_count = max(1, math.ceil(bus_count / len(DEMO_ROUTES)))
                normalized_offset = (bus_on_route_idx / per_route_count) * len(waypoints)
                segment_index = int(math.floor(normalized_offset)) % len(waypoints)
                segment_progress = normalized_offset - math.floor(normalized_offset)
                next_index = (segment_index + 1) % len(waypoints)
                pos = _interpolate(waypoints[segment_index], waypoints[next_index], segment_progress)
                heading = _compute_bearing(
                    waypoints[segment_index][0],
                    waypoints[segment_index][1],
                    waypoints[next_index][0],
                    waypoints[next_index][1],
                )
                state = SimulatedBusState(
                    bus_id=bus_id,
                    device_id=device_id,
                    registration=registration,
                    route_index=route_index,
                    route_name=route["name"],
                    segment_index=segment_index,
                    segment_progress=segment_progress,
                    sequence=1,
                    speed_kmh=round(38.0 + ((idx % 5) - 2) * 3.0, 1),
                    latitude=round(pos[0], 6),
                    longitude=round(pos[1], 6),
                    heading_deg=heading,
                    next_emit_monotonic=start_monotonic + (idx / bus_count) * REPORT_INTERVAL_SECONDS,
                )

            new_buses[bus_id] = state
            new_metadata[bus_id] = BusMetadata(
                bus_id=bus_id,
                registration=registration,
                route_name=route["name"],
                device_id=device_id,
            )

            if bus_id in self.latest_positions:
                new_positions[bus_id] = self.latest_positions[bus_id]
            else:
                initial_reading = TelemetryReading(
                    schema_version=1,
                    bus_id=bus_id,
                    device_id=device_id,
                    sequence=state.sequence,
                    latitude=state.latitude,
                    longitude=state.longitude,
                    speed_kmh=state.speed_kmh,
                    heading_deg=state.heading_deg,
                    gps_valid=True,
                    fix_time=now_iso,
                    received_at=now_iso,
                )
                new_positions[bus_id] = initial_reading

        self.buses = new_buses
        self.metadata = new_metadata
        self.latest_positions = new_positions

    def update_faults(self, faults: FaultConfig) -> None:
        self.faults = faults
        if not faults.device_silence:
            for bus in self.buses.values():
                bus.silent_until_monotonic = None

    def ingest_reading(self, raw: dict[str, Any], now: datetime | None = None) -> tuple[bool, str | None]:
        """
        Validates and applies a reading to canonical in-memory state.
        Rejects invalid packets, exact duplicates (device_id + sequence), and
        older fix_time readings while allowing sequence resets with newer fix_time.
        """
        reading, err = validate_telemetry_payload(raw, now=now)
        if reading is None:
            self.stats.rejected_invalid += 1
            return False, err

        existing = self.latest_positions.get(reading.bus_id)
        if existing is not None:
            new_fix = parse_iso_datetime(reading.fix_time)
            old_fix = parse_iso_datetime(existing.fix_time)

            if new_fix < old_fix:
                self.stats.rejected_out_of_order += 1
                return False, "out_of_order_fix_time"

            if existing.device_id == reading.device_id and existing.sequence == reading.sequence:
                self.stats.rejected_duplicate += 1
                return False, "duplicate_sequence"

            # Per API-CONTRACT.md section 5: gps_valid=false updates status only, not coordinates
            if not reading.gps_valid:
                reading = reading.model_copy(
                    update={
                        "latitude": existing.latitude,
                        "longitude": existing.longitude,
                    }
                )

        self.latest_positions[reading.bus_id] = reading
        self.stats.accepted += 1
        return True, None

    def _advance_bus(self, bus: SimulatedBusState) -> None:
        waypoints = DEMO_ROUTES[bus.route_index]["waypoints"]
        prev_lat, prev_lon = bus.latitude, bus.longitude

        delta_speed = (random.random() - 0.5) * 6.0
        bus.speed_kmh = round(min(55.0, max(18.0, bus.speed_kmh + delta_speed)), 1)

        step = 0.015 + (bus.speed_kmh / 200.0) * 0.025
        bus.segment_progress += step
        if bus.segment_progress >= 1.0:
            bus.segment_progress -= 1.0
            bus.segment_index = (bus.segment_index + 1) % len(waypoints)

        p1 = waypoints[bus.segment_index]
        p2 = waypoints[(bus.segment_index + 1) % len(waypoints)]
        next_lat, next_lon = _interpolate(p1, p2, bus.segment_progress)

        bus.latitude = round(next_lat, 6)
        bus.longitude = round(next_lon, 6)
        bus.heading_deg = _compute_bearing(prev_lat, prev_lon, bus.latitude, bus.longitude)
        bus.sequence += 1

    def step(self, now_monotonic: float, now_utc: datetime | None = None) -> list[dict[str, Any]]:
        """
        Advances any buses whose staggered 5-second slot is due, applies canonical
        ingestion rules, and returns raw WebSocket payloads to broadcast.
        """
        utc_now = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc)
        emitted_payloads: list[dict[str, Any]] = []

        for idx, bus in enumerate(self.buses.values()):
            if now_monotonic < bus.next_emit_monotonic:
                continue

            while bus.next_emit_monotonic <= now_monotonic:
                bus.next_emit_monotonic += REPORT_INTERVAL_SECONDS

            bus.tx_count += 1

            # Fault: device_silence on BUS_005 (>60s silence window)
            if self.faults.device_silence and idx == 4:
                if bus.silent_until_monotonic is None and bus.tx_count >= 2:
                    bus.silent_until_monotonic = now_monotonic + SILENCE_DURATION_SECONDS
                if bus.silent_until_monotonic is not None and now_monotonic < bus.silent_until_monotonic:
                    continue
                if bus.silent_until_monotonic is not None and now_monotonic >= bus.silent_until_monotonic:
                    bus.silent_until_monotonic = None

            self._advance_bus(bus)

            # Fault: sequence_reset on BUS_006 every 5th tx
            if self.faults.sequence_reset and idx == 5 and bus.tx_count % 5 == 0:
                bus.sequence = 1

            gps_valid = not (self.faults.gps_failure and idx == 3)
            now_iso = utc_now_iso(utc_now)

            candidate: dict[str, Any] = {
                "schema_version": 1,
                "bus_id": bus.bus_id,
                "device_id": bus.device_id,
                "sequence": bus.sequence,
                "latitude": bus.latitude,
                "longitude": bus.longitude,
                "speed_kmh": bus.speed_kmh,
                "heading_deg": bus.heading_deg,
                "gps_valid": gps_valid,
                "fix_time": now_iso,
                "received_at": now_iso,
            }

            # Fault: invalid_coordinates on BUS_003 every 4th tx
            if self.faults.invalid_coordinates and idx == 2 and bus.tx_count % 4 == 0:
                candidate["latitude"] = 999.0

            self.ingest_reading(candidate, now=utc_now)
            emitted_payloads.append(candidate)
            self.stats.emitted_total += 1

            # Fault: duplicate_packet on BUS_001 every 3rd tx (exact duplicate of current packet)
            if (
                self.faults.duplicate_packet
                and idx == 0
                and bus.tx_count % 3 == 0
                and candidate.get("latitude") != 999.0
            ):
                self.ingest_reading(candidate, now=utc_now)
                emitted_payloads.append(dict(candidate))
                self.stats.emitted_total += 1

            # Fault: out_of_order_packet on BUS_002 every 4th tx
            if self.faults.out_of_order_packet and idx == 1 and bus.tx_count % 4 == 0:
                stale_fix_iso = utc_now_iso(utc_now - timedelta(seconds=20))
                out_of_order = {
                    **candidate,
                    "sequence": bus.sequence + 1000,
                    "fix_time": stale_fix_iso,
                }
                self.ingest_reading(out_of_order, now=utc_now)
                emitted_payloads.append(out_of_order)
                self.stats.emitted_total += 1

            if candidate.get("latitude") != 999.0:
                bus.last_emitted_payload = dict(candidate)

        return emitted_payloads
