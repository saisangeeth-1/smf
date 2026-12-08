import { describe, expect, it } from 'vitest'
import { computeBusStatus, STATUS_THRESHOLDS } from '../src/utils/status'

const BASE_NOW = Date.parse('2026-12-08T04:31:00.000Z')

function makeReading(overrides: {
  received_at?: string
  fix_time?: string
  gps_valid?: boolean
  speed_kmh?: number
}) {
  return {
    received_at: new Date(BASE_NOW).toISOString(),
    fix_time: new Date(BASE_NOW).toISOString(),
    gps_valid: true,
    speed_kmh: 25,
    ...overrides,
  }
}

describe('computeBusStatus', () => {
  it('returns moving when contact and fix are fresh, gps is valid, and speed > 3', () => {
    const reading = makeReading({ speed_kmh: 35 })
    expect(computeBusStatus(reading, BASE_NOW, 0)).toBe('moving')
  })

  it('returns stopped when speed is <= 3 km/h', () => {
    const atBoundary = makeReading({ speed_kmh: STATUS_THRESHOLDS.movingSpeedKmh })
    const aboveBoundary = makeReading({ speed_kmh: 3.1 })
    const zeroSpeed = makeReading({ speed_kmh: 0 })

    expect(computeBusStatus(atBoundary, BASE_NOW, 0)).toBe('stopped')
    expect(computeBusStatus(zeroSpeed, BASE_NOW, 0)).toBe('stopped')
    expect(computeBusStatus(aboveBoundary, BASE_NOW, 0)).toBe('moving')
  })

  it('returns stale when gps_valid is false even if timestamps are fresh', () => {
    const reading = makeReading({ gps_valid: false, speed_kmh: 40 })
    expect(computeBusStatus(reading, BASE_NOW, 0)).toBe('stale')
  })

  it('returns stale only when fix age strictly exceeds 15 s', () => {
    const atBoundary = makeReading({
      fix_time: new Date(BASE_NOW - STATUS_THRESHOLDS.staleFixAgeMs).toISOString(),
      speed_kmh: 20,
    })
    const pastBoundary = makeReading({
      fix_time: new Date(BASE_NOW - STATUS_THRESHOLDS.staleFixAgeMs - 1).toISOString(),
      speed_kmh: 20,
    })

    expect(computeBusStatus(atBoundary, BASE_NOW, 0)).toBe('moving')
    expect(computeBusStatus(pastBoundary, BASE_NOW, 0)).toBe('stale')
  })

  it('returns offline only when device contact age strictly exceeds 60 s', () => {
    const atBoundary = makeReading({
      received_at: new Date(
        BASE_NOW - STATUS_THRESHOLDS.offlineContactAgeMs,
      ).toISOString(),
      fix_time: new Date(BASE_NOW).toISOString(),
      speed_kmh: 20,
    })
    const pastBoundary = makeReading({
      received_at: new Date(
        BASE_NOW - STATUS_THRESHOLDS.offlineContactAgeMs - 1,
      ).toISOString(),
      fix_time: new Date(BASE_NOW).toISOString(),
      gps_valid: false,
      speed_kmh: 20,
    })

    expect(computeBusStatus(atBoundary, BASE_NOW, 0)).toBe('moving')
    expect(computeBusStatus(pastBoundary, BASE_NOW, 0)).toBe('offline')
  })

  it('applies serverOffsetMs so a skewed local clock does not mislabel buses', () => {
    // Local clock is 2 minutes ahead of server time; offset = -120_000 ms
    const reading = makeReading({
      received_at: new Date(BASE_NOW).toISOString(),
      fix_time: new Date(BASE_NOW).toISOString(),
      speed_kmh: 30,
    })
    const skewedLocalNow = BASE_NOW + 120_000
    expect(computeBusStatus(reading, skewedLocalNow, 0)).toBe('offline')
    expect(computeBusStatus(reading, skewedLocalNow, -120_000)).toBe('moving')
  })
})
