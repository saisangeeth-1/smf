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

const BUS_COUNT = 10
const TICK_INTERVAL_MS = 5000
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

  const bearing = (toDegrees(Math.atan2(y, x)) + 360) % 360
  return Math.round(bearing * 10) / 10
}

function interpolate(from: Waypoint, to: Waypoint, t: number): Waypoint {
  return {
    latitude: from.latitude + (to.latitude - from.latitude) * t,
    longitude: from.longitude + (to.longitude - from.longitude) * t,
  }
}

function createInitialBuses(): SimulatedBus[] {
  return Array.from({ length: BUS_COUNT }, (_, idx) => {
    const busNum = String(idx + 1).padStart(3, '0')
    const routeIndex = idx % DEMO_ROUTES.length
    const route = DEMO_ROUTES[routeIndex]
    const waypoints = route.waypoints
    const segmentIndex = idx % waypoints.length
    const nextIndex = (segmentIndex + 1) % waypoints.length
    const segmentProgress = ((idx * 0.19) % 0.8) + 0.1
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
      latitude: pos.latitude,
      longitude: pos.longitude,
      headingDeg: computeBearing(waypoints[segmentIndex], waypoints[nextIndex]),
    }
  })
}

/**
 * Mock FleetDataSource that simulates 10 buses moving along 2 Chennai demo
 * routes, emitting one validated reading per bus every 5 seconds.
 */
export class MockFleetDataSource implements FleetDataSource {
  private listeners = new Set<ReadingListener>()
  private timerId: ReturnType<typeof setInterval> | null = null
  private buses: SimulatedBus[] = createInitialBuses()

  start(): void {
    if (this.timerId !== null) {
      return
    }

    this.emitAll()
    this.timerId = setInterval(() => {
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

      // Slight deterministic + random speed variation within realistic urban range
      const deltaSpeed = (Math.random() - 0.5) * 6
      bus.speedKmh = Math.round(
        Math.min(55, Math.max(18, bus.speedKmh + deltaSpeed)) * 10,
      ) / 10

      // Step along current segment proportional to speed
      const step = 0.12 + (bus.speedKmh / 200) * 0.18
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

  private emitAll(): void {
    const nowIso = new Date().toISOString()

    for (const bus of this.buses) {
      const candidate = {
        schema_version: 1,
        bus_id: bus.busId,
        device_id: bus.deviceId,
        sequence: bus.sequence,
        latitude: bus.latitude,
        longitude: bus.longitude,
        speed_kmh: bus.speedKmh,
        heading_deg: bus.headingDeg,
        gps_valid: true,
        fix_time: nowIso,
        received_at: nowIso,
      }

      const parsed = telemetryReadingSchema.safeParse(candidate)
      if (!parsed.success) {
        console.warn('Mock telemetry reading failed validation', parsed.error)
        continue
      }

      for (const listener of this.listeners) {
        listener(parsed.data)
      }
    }
  }
}
