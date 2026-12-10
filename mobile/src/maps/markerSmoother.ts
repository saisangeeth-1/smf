import type { BusStatus } from '../utils/status'

export interface MarkerAnimationState {
  busId: string
  startLon: number
  startLat: number
  targetLon: number
  targetLat: number
  startHeading: number
  targetHeading: number
  startTimeMs: number
  durationMs: number
  lastFixMs: number
}

export const MIN_ANIMATION_MS = 1000
export const MAX_ANIMATION_MS = 6000

export function shortestAngleDelta(fromDeg: number, toDeg: number): number {
  return ((toDeg - fromDeg + 540) % 360) - 180
}

export function interpolateHeading(
  fromDeg: number,
  toDeg: number,
  t: number,
): number {
  const delta = shortestAngleDelta(fromDeg, toDeg)
  return (fromDeg + delta * t + 360) % 360
}

export function clampAnimationDuration(fixDeltaMs: number): number {
  if (!Number.isFinite(fixDeltaMs) || fixDeltaMs <= 0) return MIN_ANIMATION_MS
  return Math.min(MAX_ANIMATION_MS, Math.max(MIN_ANIMATION_MS, fixDeltaMs))
}

export function stepMarkerSmoother(
  states: Map<string, MarkerAnimationState>,
  readings: {
    bus_id: string
    longitude: number
    latitude: number
    heading_deg: number
    fix_time: string
    status: BusStatus
  }[],
  nowMs: number,
  reducedMotion: boolean,
): Map<string, { lon: number; lat: number; heading: number }> {
  const activeIds = new Set<string>()
  const out = new Map<string, { lon: number; lat: number; heading: number }>()

  for (const r of readings) {
    activeIds.add(r.bus_id)
    const fixMs = Date.parse(r.fix_time)
    const prev = states.get(r.bus_id)

    // Never extrapolate/interpolate stale or offline vehicles, or when reduced motion is on
    if (reducedMotion || r.status === 'stale' || r.status === 'offline' || !prev) {
      states.set(r.bus_id, {
        busId: r.bus_id,
        startLon: r.longitude,
        startLat: r.latitude,
        targetLon: r.longitude,
        targetLat: r.latitude,
        startHeading: r.heading_deg,
        targetHeading: r.heading_deg,
        startTimeMs: nowMs,
        durationMs: MIN_ANIMATION_MS,
        lastFixMs: fixMs,
      })
      out.set(r.bus_id, { lon: r.longitude, lat: r.latitude, heading: r.heading_deg })
      continue
    }

    // Evaluate current visual position before starting a new segment (interruptible!)
    const prevT = Math.min(1, Math.max(0, (nowMs - prev.startTimeMs) / prev.durationMs))
    const curLon = prev.startLon + (prev.targetLon - prev.startLon) * prevT
    const curLat = prev.startLat + (prev.targetLat - prev.startLat) * prevT
    const curHead = interpolateHeading(prev.startHeading, prev.targetHeading, prevT)

    if (fixMs > prev.lastFixMs) {
      const durationMs = clampAnimationDuration(fixMs - prev.lastFixMs)
      states.set(r.bus_id, {
        busId: r.bus_id,
        startLon: curLon,
        startLat: curLat,
        targetLon: r.longitude,
        targetLat: r.latitude,
        startHeading: curHead,
        targetHeading: r.heading_deg,
        startTimeMs: nowMs,
        durationMs,
        lastFixMs: fixMs,
      })
      out.set(r.bus_id, { lon: curLon, lat: curLat, heading: curHead })
    } else {
      out.set(r.bus_id, { lon: curLon, lat: curLat, heading: curHead })
    }
  }

  for (const id of states.keys()) {
    if (!activeIds.has(id)) states.delete(id)
  }
  return out
}
