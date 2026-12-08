import type { TelemetryReading } from '../types/telemetry'

export const MIN_ANIMATION_MS = 1000
export const MAX_ANIMATION_MS = 6000
export const MAX_ANIMATED_JUMP_METERS = 500
export const TARGET_FPS = 15
export const FRAME_INTERVAL_MS = 1000 / TARGET_FPS

export interface DisplayPosition {
  latitude: number
  longitude: number
  heading_deg: number
}

interface BusAnimState {
  fromLat: number
  fromLon: number
  fromHeading: number
  toLat: number
  toLon: number
  toHeading: number
  lastFixMs: number
  startTimeMs: number
  durationMs: number
}

const EARTH_RADIUS_M = 6_371_000

export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

/**
 * Interpolates between two headings (0..360) along the shortest angular path.
 */
export function interpolateHeading(
  fromDeg: number,
  toDeg: number,
  t: number,
): number {
  const delta = ((toDeg - fromDeg + 540) % 360) - 180
  return (fromDeg + delta * t + 360) % 360
}

export function clampAnimationDuration(fixDeltaMs: number): number {
  if (!Number.isFinite(fixDeltaMs) || fixDeltaMs <= 0) {
    return MIN_ANIMATION_MS
  }
  return Math.min(MAX_ANIMATION_MS, Math.max(MIN_ANIMATION_MS, fixDeltaMs))
}

function sampleState(state: BusAnimState, nowMs: number): DisplayPosition {
  if (state.durationMs <= 0) {
    return {
      latitude: state.toLat,
      longitude: state.toLon,
      heading_deg: state.toHeading,
    }
  }
  const elapsed = nowMs - state.startTimeMs
  const t = Math.min(1, Math.max(0, elapsed / state.durationMs))

  return {
    latitude: state.fromLat + (state.toLat - state.fromLat) * t,
    longitude: state.fromLon + (state.toLon - state.fromLon) * t,
    heading_deg: interpolateHeading(state.fromHeading, state.toHeading, t),
  }
}

/**
 * Visual-only marker interpolation state per bus. Raw store readings and
 * trails remain untouched.
 */
export class MarkerSmoother {
  private states = new Map<string, BusAnimState>()

  sync(buses: Record<string, TelemetryReading>, nowMs: number): void {
    for (const busId of this.states.keys()) {
      if (!(busId in buses)) {
        this.states.delete(busId)
      }
    }

    for (const [busId, reading] of Object.entries(buses)) {
      const fixMs = Date.parse(reading.fix_time)
      const prev = this.states.get(busId)

      if (!prev) {
        this.states.set(busId, {
          fromLat: reading.latitude,
          fromLon: reading.longitude,
          fromHeading: reading.heading_deg,
          toLat: reading.latitude,
          toLon: reading.longitude,
          toHeading: reading.heading_deg,
          lastFixMs: fixMs,
          startTimeMs: nowMs,
          durationMs: 0,
        })
        continue
      }

      if (
        prev.toLat === reading.latitude &&
        prev.toLon === reading.longitude &&
        prev.toHeading === reading.heading_deg
      ) {
        continue
      }

      const current = sampleState(prev, nowMs)
      const jumpMeters = haversineMeters(
        current.latitude,
        current.longitude,
        reading.latitude,
        reading.longitude,
      )

      if (jumpMeters > MAX_ANIMATED_JUMP_METERS) {
        this.states.set(busId, {
          fromLat: reading.latitude,
          fromLon: reading.longitude,
          fromHeading: reading.heading_deg,
          toLat: reading.latitude,
          toLon: reading.longitude,
          toHeading: reading.heading_deg,
          lastFixMs: fixMs,
          startTimeMs: nowMs,
          durationMs: 0,
        })
        continue
      }

      const durationMs = clampAnimationDuration(fixMs - prev.lastFixMs)
      this.states.set(busId, {
        fromLat: current.latitude,
        fromLon: current.longitude,
        fromHeading: current.heading_deg,
        toLat: reading.latitude,
        toLon: reading.longitude,
        toHeading: reading.heading_deg,
        lastFixMs: fixMs,
        startTimeMs: nowMs,
        durationMs,
      })
    }
  }

  getDisplayPosition(
    busId: string,
    reading: TelemetryReading,
    nowMs: number,
  ): DisplayPosition {
    const state = this.states.get(busId)
    if (!state) {
      return {
        latitude: reading.latitude,
        longitude: reading.longitude,
        heading_deg: reading.heading_deg,
      }
    }
    return sampleState(state, nowMs)
  }

  isAnimating(nowMs: number): boolean {
    for (const state of this.states.values()) {
      if (state.durationMs > 0 && nowMs - state.startTimeMs < state.durationMs) {
        return true
      }
    }
    return false
  }
}
