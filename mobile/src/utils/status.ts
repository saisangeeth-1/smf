import type { TelemetryReading } from '../types/telemetry'

export type BusStatus = 'moving' | 'stopped' | 'stale' | 'offline'

export const STATUS_THRESHOLDS = {
  offlineContactAgeMs: 60_000,
  staleFixAgeMs: 15_000,
  movingSpeedKmh: 3,
} as const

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
