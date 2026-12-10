import {
  DEMO_ROUTES,
  demoRouteToLineString,
  type Waypoint,
} from './demoRoutes'
import type {
  FleetChangePayload,
  FleetDataSource,
  FleetRoute,
  ReadingListener,
} from './FleetDataSource'

export type FleetSizeOption = 10 | 30 | 60 | 120
export type PlaybackSpeed = 1 | 2 | 5

const BASE_TICK_INTERVAL_MS = 5000
const BASE_SPEED_KMH = 38

interface SimulatedBus {
  busId: string
  deviceId: string
  routeIndex: number
  segmentIndex: number
  segmentProgress: number
  sequence: number
  speedKmh: number
  latitude: number
  longitude: number
  headingDeg: number
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180
}

function toDegrees(rad: number): number {
  return (rad * 180) / Math.PI
}

function computeBearing(from: Waypoint, to: Waypoint): number {
  const lat1 = toRadians(from.latitude)
  const lat2 = toRadians(to.latitude)
  const dLon = toRadians(to.longitude - from.longitude)
  const y = Math.sin(dLon) * Math.cos(lat2)
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon)
  return Math.round(((toDegrees(Math.atan2(y, x)) + 360) % 360) * 10) / 10
}

function interpolate(from: Waypoint, to: Waypoint, t: number): Waypoint {
  return {
    latitude: from.latitude + (to.latitude - from.latitude) * t,
    longitude: from.longitude + (to.longitude - from.longitude) * t,
  }
}

function createSimulatedBus(idx: number, totalCount: number): SimulatedBus {
  const busNum = String(idx + 1).padStart(3, '0')
  const routeIndex = idx % DEMO_ROUTES.length
  const route = DEMO_ROUTES[routeIndex]
  const waypoints = route.waypoints
  const busOnRouteIdx = Math.floor(idx / DEMO_ROUTES.length)
  const perRouteCount = Math.max(1, Math.ceil(totalCount / DEMO_ROUTES.length))
  const normalizedOffset = (busOnRouteIdx / perRouteCount) * waypoints.length
  const segmentIndex = Math.floor(normalizedOffset) % waypoints.length
  const segmentProgress = normalizedOffset - Math.floor(normalizedOffset)
  const nextIndex = (segmentIndex + 1) % waypoints.length
  const pos = interpolate(waypoints[segmentIndex], waypoints[nextIndex], segmentProgress)

  return {
    busId: `BUS_${busNum}`,
    deviceId: `DEV_${busNum}`,
    routeIndex,
    segmentIndex,
    segmentProgress,
    sequence: 1,
    speedKmh: BASE_SPEED_KMH + ((idx % 5) - 2) * 3,
    latitude: Number(pos.latitude.toFixed(6)),
    longitude: Number(pos.longitude.toFixed(6)),
    headingDeg: computeBearing(waypoints[segmentIndex], waypoints[nextIndex]),
  }
}

export class MockFleetDataSource implements FleetDataSource {
  private fleetSize: FleetSizeOption
  private playbackSpeed: PlaybackSpeed
  private buses: SimulatedBus[] = []
  private nextTickAt: number[] = []
  private readingListeners = new Set<ReadingListener>()
  private fleetListeners = new Set<(payload: FleetChangePayload) => void>()
  private intervalId: ReturnType<typeof setInterval> | null = null

  constructor(fleetSize: FleetSizeOption = 120, playbackSpeed: PlaybackSpeed = 1) {
    this.fleetSize = fleetSize
    this.playbackSpeed = playbackSpeed
    this.rebuildFleet()
  }

  private rebuildFleet(): void {
    this.buses = Array.from({ length: this.fleetSize }, (_, i) =>
      createSimulatedBus(i, this.fleetSize),
    )
    const now = Date.now()
    const staggerMs = BASE_TICK_INTERVAL_MS / Math.max(1, this.fleetSize)
    this.nextTickAt = this.buses.map((_, i) => now + i * staggerMs)
  }

  setFleetSize(nextSize: FleetSizeOption): void {
    if (this.fleetSize === nextSize) return
    this.fleetSize = nextSize
    this.rebuildFleet()
    const payload: FleetChangePayload = {
      busIds: this.buses.map((b) => b.busId),
      busRoutes: this.getBusRoutes(),
      busRouteIds: this.getBusRouteIds(),
    }
    for (const listener of this.fleetListeners) {
      listener(payload)
    }
  }

  setPlaybackSpeed(speed: PlaybackSpeed): void {
    this.playbackSpeed = speed
  }

  getFleetSize(): FleetSizeOption {
    return this.fleetSize
  }

  getPlaybackSpeed(): PlaybackSpeed {
    return this.playbackSpeed
  }

  getBusRoutes(): Record<string, string> {
    const map: Record<string, string> = {}
    for (const bus of this.buses) {
      map[bus.busId] = DEMO_ROUTES[bus.routeIndex].name
    }
    return map
  }

  getBusRouteIds(): Record<string, string> {
    const map: Record<string, string> = {}
    for (const bus of this.buses) {
      map[bus.busId] = DEMO_ROUTES[bus.routeIndex].id
    }
    return map
  }

  getRoutes(): FleetRoute[] {
    return DEMO_ROUTES.map((r) => ({
      id: r.id,
      name: r.name,
      colour: r.colour,
      geometry: demoRouteToLineString(r),
    }))
  }

  subscribe(listener: ReadingListener): () => void {
    this.readingListeners.add(listener)
    return () => {
      this.readingListeners.delete(listener)
    }
  }

  onFleetChange(listener: (payload: FleetChangePayload) => void): () => void {
    this.fleetListeners.add(listener)
    return () => {
      this.fleetListeners.delete(listener)
    }
  }

  private emitReading(bus: SimulatedBus, nowMs: number): void {
    const iso = new Date(nowMs).toISOString()
    const payload = {
      schema_version: 1,
      bus_id: bus.busId,
      device_id: bus.deviceId,
      sequence: bus.sequence++,
      latitude: bus.latitude,
      longitude: bus.longitude,
      speed_kmh: bus.speedKmh,
      heading_deg: bus.headingDeg,
      gps_valid: true,
      fix_time: iso,
      received_at: iso,
    }
    for (const listener of this.readingListeners) {
      listener(payload)
    }
  }

  private advanceBus(bus: SimulatedBus, dtSeconds: number): void {
    const route = DEMO_ROUTES[bus.routeIndex]
    const waypoints = route.waypoints
    const step = (dtSeconds * (bus.speedKmh / 36)) * 0.04
    let nextProgress = bus.segmentProgress + step
    let segIdx = bus.segmentIndex
    while (nextProgress >= 1) {
      nextProgress -= 1
      segIdx = (segIdx + 1) % waypoints.length
    }
    const nextIdx = (segIdx + 1) % waypoints.length
    const pos = interpolate(waypoints[segIdx], waypoints[nextIdx], nextProgress)
    bus.segmentIndex = segIdx
    bus.segmentProgress = nextProgress
    bus.latitude = Number(pos.latitude.toFixed(6))
    bus.longitude = Number(pos.longitude.toFixed(6))
    bus.headingDeg = computeBearing(waypoints[segIdx], waypoints[nextIdx])
    bus.speedKmh = Number(
      Math.max(0, Math.min(58, bus.speedKmh + (Math.random() - 0.5) * 2)).toFixed(1),
    )
  }

  start(): void {
    if (this.intervalId !== null) return
    const now = Date.now()
    // Emit initial batch immediately so UI populates cleanly
    for (const bus of this.buses) {
      this.emitReading(bus, now)
    }
    this.intervalId = setInterval(() => {
      const tickNow = Date.now()
      const intervalMs = BASE_TICK_INTERVAL_MS / this.playbackSpeed
      for (let i = 0; i < this.buses.length; i++) {
        if (tickNow >= this.nextTickAt[i]) {
          this.advanceBus(this.buses[i], (BASE_TICK_INTERVAL_MS / 1000) * this.playbackSpeed)
          this.emitReading(this.buses[i], tickNow)
          this.nextTickAt[i] = tickNow + intervalMs
        }
      }
    }, 200)
  }

  stop(): void {
    if (this.intervalId !== null) {
      clearInterval(this.intervalId)
      this.intervalId = null
    }
  }
}
