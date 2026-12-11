import type { TelemetryReading } from '../types/telemetry'

export type BusStatus = 'moving' | 'stopped' | 'stale' | 'offline'

/**
 * Single source of truth for bus status thresholds (AGENTS.md section 4).
 */
export const STATUS_THRESHOLDS = {
  offlineContactAgeMs: 60_000,
  staleFixAgeMs: 15_000,
  movingSpeedKmh: 3,
} as const

/**
 * Computes bus status from two independent clocks:
 * - Device contact age = serverNow - received_at
 * - GPS fix age = serverNow - fix_time
 *
 * `serverOffsetMs` = serverTimeMs - localTimeMs so a skewed client clock does
 * not misclassify buses.
 */
export function computeBusStatus(
  reading: Pick<
    TelemetryReading,
    'received_at' | 'fix_time' | 'gps_valid' | 'speed_kmh'
  > | undefined,
  localNowMs: number,
  serverOffsetMs = 0,
): BusStatus {
  if (!reading) return 'offline'
  const serverNowMs = localNowMs + serverOffsetMs
  const contactAgeMs = serverNowMs - Date.parse(reading.received_at)
  const fixAgeMs = serverNowMs - Date.parse(reading.fix_time)

  if (contactAgeMs > STATUS_THRESHOLDS.offlineContactAgeMs) {
    return 'offline'
  }

  if (fixAgeMs > STATUS_THRESHOLDS.staleFixAgeMs || !reading.gps_valid) {
    return 'stale'
  }

  if (reading.speed_kmh > STATUS_THRESHOLDS.movingSpeedKmh) {
    return 'moving'
  }

  return 'stopped'
}
