import { telemetryReadingSchema } from '../types/telemetry'
import {
  DEMO_ROUTES,
  demoRouteToLineString,
  type Waypoint,
} from './demoRoutes'
import type {
  FleetDataSource,
  FleetRoute,
  ReadingListener,
} from './FleetDataSource'

const TICK_INTERVAL_MS = 5000
const BASE_SPEED_KMH = 38

export interface MockFaultConfig {
  busCount: number
  duplicatePackets: boolean
  outOfOrderPackets: boolean
  invalidCoordinates: boolean
  gpsInvalidPeriods: boolean
  silentBus: boolean
}

/**
 * Single config object controlling mock fleet size and fault injection.
 * All faults are off by default.
 */
export const MOCK_FAULT_CONFIG: MockFaultConfig = {
  busCount: 10,
  duplicatePackets: false,
  outOfOrderPackets: false,
  invalidCoordinates: false,
  gpsInvalidPeriods: false,
  silentBus: false,
}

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
  lastEmittedPayload?: Record<string, unknown>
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

  const bearing = (toDegrees(Math.atan2(y, x)) + 360) % 360
  return Math.round(bearing * 10) / 10
}

function interpolate(from: Waypoint, to: Waypoint, t: number): Waypoint {
  return {
    latitude: from.latitude + (to.latitude - from.latitude) * t,
    longitude: from.longitude + (to.longitude - from.longitude) * t,
  }
}

function createInitialBuses(busCount: number): SimulatedBus[] {
  return Array.from({ length: busCount }, (_, idx) => {
    const busNum = String(idx + 1).padStart(3, '0')
    const routeIndex = idx % DEMO_ROUTES.length
    const route = DEMO_ROUTES[routeIndex]
    const waypoints = route.waypoints
    const busOnRouteIdx = Math.floor(idx / DEMO_ROUTES.length)
    const perRouteCount = Math.max(1, Math.ceil(busCount / DEMO_ROUTES.length))
    const normalizedOffset = (busOnRouteIdx / perRouteCount) * waypoints.length
    const segmentIndex = Math.floor(normalizedOffset) % waypoints.length
    const segmentProgress = normalizedOffset - Math.floor(normalizedOffset)
    const nextIndex = (segmentIndex + 1) % waypoints.length
    const pos = interpolate(
      waypoints[segmentIndex],
      waypoints[nextIndex],
      segmentProgress,
    )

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
  })
}

/**
 * Mock FleetDataSource that simulates `config.busCount` buses moving along
 * 2 Chennai demo routes, with optional fault injection.
 */
export class MockFleetDataSource implements FleetDataSource {
  private listeners = new Set<ReadingListener>()
  private timerId: ReturnType<typeof setInterval> | null = null
  private config: MockFaultConfig
  private buses: SimulatedBus[]
  private tickCount = 0

  constructor(config: MockFaultConfig = MOCK_FAULT_CONFIG) {
    this.config = config
    this.buses = createInitialBuses(config.busCount)
  }

  start(): void {
    if (this.timerId !== null) {
      return
    }

    this.emitAll()
    this.timerId = setInterval(() => {
      this.tickCount += 1
      this.advanceBuses()
      this.emitAll()
    }, TICK_INTERVAL_MS)
  }

  stop(): void {
    if (this.timerId !== null) {
      clearInterval(this.timerId)
      this.timerId = null
    }
  }

  subscribe(listener: ReadingListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getBusRoutes(): Record<string, string> {
    const routes: Record<string, string> = {}
    for (const bus of this.buses) {
      routes[bus.busId] = DEMO_ROUTES[bus.routeIndex].name
    }
    return routes
  }

  getBusRouteIds(): Record<string, string> {
    const routeIds: Record<string, string> = {}
    for (const bus of this.buses) {
      routeIds[bus.busId] = DEMO_ROUTES[bus.routeIndex].id
    }
    return routeIds
  }

  getRoutes(): FleetRoute[] {
    return DEMO_ROUTES.map((route) => ({
      id: route.id,
      name: route.name,
      colour: route.colour,
      geometry: demoRouteToLineString(route),
    }))
  }

  private advanceBuses(): void {
    for (const bus of this.buses) {
      const waypoints = DEMO_ROUTES[bus.routeIndex].waypoints
      const prevPos: Waypoint = {
        latitude: bus.latitude,
        longitude: bus.longitude,
      }

      const deltaSpeed = (Math.random() - 0.5) * 6
      bus.speedKmh =
        Math.round(Math.min(55, Math.max(18, bus.speedKmh + deltaSpeed)) * 10) /
        10

      const step = 0.015 + (bus.speedKmh / 200) * 0.025
      bus.segmentProgress += step

      if (bus.segmentProgress >= 1) {
        bus.segmentProgress -= 1
        bus.segmentIndex = (bus.segmentIndex + 1) % waypoints.length
      }

      const from = waypoints[bus.segmentIndex]
      const to = waypoints[(bus.segmentIndex + 1) % waypoints.length]
      const nextPos = interpolate(from, to, bus.segmentProgress)

      bus.latitude = Number(nextPos.latitude.toFixed(6))
      bus.longitude = Number(nextPos.longitude.toFixed(6))
      bus.headingDeg = computeBearing(prevPos, nextPos)
      bus.sequence += 1
    }
  }

  private emitRaw(payload: unknown): void {
    for (const listener of this.listeners) {
      listener(payload)
    }
  }

  private emitAll(): void {
    const nowMs = Date.now()
    const nowIso = new Date(nowMs).toISOString()

    for (let idx = 0; idx < this.buses.length; idx += 1) {
      const bus = this.buses[idx]

      // Fault: bus 5 goes silent for ticks 2..15 (turns stale then offline)
      if (
        this.config.silentBus &&
        idx === 4 &&
        this.tickCount >= 2 &&
        this.tickCount <= 15
      ) {
        continue
      }

      const gpsInvalidPeriod =
        this.config.gpsInvalidPeriods &&
        idx === 3 &&
        this.tickCount % 8 >= 3 &&
        this.tickCount % 8 <= 5

      const candidate: Record<string, unknown> = {
        schema_version: 1,
        bus_id: bus.busId,
        device_id: bus.deviceId,
        sequence: bus.sequence,
        latitude: bus.latitude,
        longitude: bus.longitude,
        speed_kmh: bus.speedKmh,
        heading_deg: bus.headingDeg,
        gps_valid: !gpsInvalidPeriod,
        fix_time: nowIso,
        received_at: nowIso,
      }

      const parsed = telemetryReadingSchema.safeParse(candidate)
      if (!parsed.success) {
        console.warn('Mock telemetry reading failed validation', parsed.error)
        continue
      }

      this.emitRaw(parsed.data)

      // Fault: duplicate packet on bus 1 every 3rd tick
      if (
        this.config.duplicatePackets &&
        idx === 0 &&
        this.tickCount > 0 &&
        this.tickCount % 3 === 0 &&
        bus.lastEmittedPayload
      ) {
        this.emitRaw(bus.lastEmittedPayload)
      }

      // Fault: out-of-order packet on bus 2 every 4th tick (older fix_time)
      if (
        this.config.outOfOrderPackets &&
        idx === 1 &&
        this.tickCount > 0 &&
        this.tickCount % 4 === 0
      ) {
        this.emitRaw({
          ...parsed.data,
          sequence: bus.sequence + 1000,
          fix_time: new Date(nowMs - 20_000).toISOString(),
        })
      }

      // Fault: invalid coordinates on bus 3 every 5th tick
      if (
        this.config.invalidCoordinates &&
        idx === 2 &&
        this.tickCount > 0 &&
        this.tickCount % 5 === 0
      ) {
        this.emitRaw({
          ...parsed.data,
          sequence: bus.sequence + 2000,
          latitude: 999,
        })
      }

      bus.lastEmittedPayload = parsed.data
    }
  }
}
