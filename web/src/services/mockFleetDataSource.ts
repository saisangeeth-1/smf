import { telemetryReadingSchema } from '../types/telemetry'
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
import {
  getMockSettings,
  subscribeMockSettings,
  updateMockSettings,
  type MockSettings,
  type PlaybackSpeed,
} from './mockSettings'

const BASE_TICK_INTERVAL_MS = 5000
const BASE_SPEED_KMH = 38

export interface SimulatedBus {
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
}

/**
 * Pure helper to scale a simulated fleet up or down while preserving existing
 * bus IDs (`BUS_001`...) and state.
 */
export function reconcileSimulatedBuses(
  existing: SimulatedBus[],
  targetCount: number,
): { buses: SimulatedBus[]; added: SimulatedBus[]; removedIds: string[] } {
  if (targetCount === existing.length) {
    return { buses: existing, added: [], removedIds: [] }
  }

  if (targetCount < existing.length) {
    const kept = existing.slice(0, targetCount)
    const removedIds = existing.slice(targetCount).map((b) => b.busId)
    return { buses: kept, added: [], removedIds }
  }

  const added: SimulatedBus[] = []
  for (let idx = existing.length; idx < targetCount; idx += 1) {
    added.push(createSimulatedBus(idx, targetCount))
  }

  return {
    buses: [...existing, ...added],
    added,
    removedIds: [],
  }
}

/**
 * Mock FleetDataSource that reads runtime-changeable `mockSettings` on every
 * tick and supports dynamic fleet scaling, fault injection, network drop, and
 * playback speed multipliers without reloading.
 */
export class MockFleetDataSource implements FleetDataSource {
  private listeners = new Set<ReadingListener>()
  private fleetListeners = new Set<(payload: FleetChangePayload) => void>()
  private timerId: ReturnType<typeof setInterval> | null = null
  private unsubscribeSettings: (() => void) | null = null
  private buses: SimulatedBus[]
  private activeSpeed: PlaybackSpeed
  private tickCount = 0

  constructor(initialSettings: MockSettings = getMockSettings()) {
    this.activeSpeed = initialSettings.playbackSpeed
    this.buses = reconcileSimulatedBuses([], initialSettings.busCount).buses
  }

  start(): void {
    if (this.timerId !== null) {
      return
    }

    const initial = getMockSettings()
    this.activeSpeed = initial.playbackSpeed
    this.syncFleetSize(initial.busCount, false)
    this.emitBuses(this.buses, initial)
    this.scheduleInterval(this.activeSpeed)

    this.unsubscribeSettings = subscribeMockSettings((next) => {
      const { added } = this.syncFleetSize(next.busCount, true)
      if (added.length > 0 && !this.isNetworkDropped(next)) {
        this.emitBuses(added, next)
      }
      if (next.playbackSpeed !== this.activeSpeed) {
        this.activeSpeed = next.playbackSpeed
        this.scheduleInterval(this.activeSpeed)
      }
    })
  }

  stop(): void {
    if (this.timerId !== null) {
      clearInterval(this.timerId)
      this.timerId = null
    }
    if (this.unsubscribeSettings) {
      this.unsubscribeSettings()
      this.unsubscribeSettings = null
    }
  }

  subscribe(listener: ReadingListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  onFleetChange(
    listener: (payload: FleetChangePayload) => void,
  ): () => void {
    this.fleetListeners.add(listener)
    return () => {
      this.fleetListeners.delete(listener)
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

  private scheduleInterval(speed: PlaybackSpeed): void {
    if (this.timerId !== null) {
      clearInterval(this.timerId)
    }
    const intervalMs = Math.max(250, Math.round(BASE_TICK_INTERVAL_MS / speed))
    this.timerId = setInterval(() => {
      this.onTick()
    }, intervalMs)
  }

  private syncFleetSize(
    targetCount: number,
    notify: boolean,
  ): { added: SimulatedBus[]; removedIds: string[] } {
    const result = reconcileSimulatedBuses(this.buses, targetCount)
    this.buses = result.buses
    if (notify && (result.added.length > 0 || result.removedIds.length > 0)) {
      const payload: FleetChangePayload = {
        busIds: this.buses.map((b) => b.busId),
        busRoutes: this.getBusRoutes(),
        busRouteIds: this.getBusRouteIds(),
      }
      for (const listener of this.fleetListeners) {
        listener(payload)
      }
    }
    return { added: result.added, removedIds: result.removedIds }
  }

  private isNetworkDropped(settings: MockSettings): boolean {
    if (settings.networkDropUntilMs === null) {
      return false
    }
    if (Date.now() < settings.networkDropUntilMs) {
      return true
    }
    updateMockSettings({ networkDropUntilMs: null })
    return false
  }

  private onTick(): void {
    const settings = getMockSettings()
    if (settings.busCount !== this.buses.length) {
      this.syncFleetSize(settings.busCount, true)
    }

    if (this.isNetworkDropped(settings)) {
      return
    }

    this.tickCount += 1
    this.advanceBuses()
    this.emitBuses(this.buses, settings)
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

  private emitBuses(targetBuses: SimulatedBus[], settings: MockSettings): void {
    const nowMs = Date.now()
    const nowIso = new Date(nowMs).toISOString()

    for (const bus of targetBuses) {
      const idx = Number(bus.busId.replace('BUS_', '')) - 1

      // Fault: bus 5 goes silent for ticks 2..15 (turns stale then offline)
      if (
        settings.silentBus &&
        idx === 4 &&
        this.tickCount >= 2 &&
        this.tickCount <= 15
      ) {
        continue
      }

      const gpsInvalidPeriod =
        settings.gpsInvalidPeriods &&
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
        settings.duplicatePackets &&
        idx === 0 &&
        this.tickCount > 0 &&
        this.tickCount % 3 === 0 &&
        bus.lastEmittedPayload
      ) {
        this.emitRaw(bus.lastEmittedPayload)
      }

      // Fault: out-of-order packet on bus 2 every 4th tick (older fix_time)
      if (
        settings.outOfOrderPackets &&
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
        settings.invalidCoordinates &&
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
