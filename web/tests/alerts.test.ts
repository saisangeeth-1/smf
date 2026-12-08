import { describe, expect, it } from 'vitest'
import type { TelemetryReading } from '../src/types/telemetry'
import {
  ALERT_COOLDOWN_MS,
  evaluateAlertTransitions,
  OVERSPEED_CONFIG,
} from '../src/utils/alerts'

const BASE_NOW = Date.parse('2026-12-08T06:00:00.000Z')

function makeReading(
  busId: string,
  overrides: Partial<TelemetryReading> = {},
): TelemetryReading {
  const iso = new Date(BASE_NOW).toISOString()
  return {
    schema_version: 1,
    bus_id: busId,
    device_id: `DEV_${busId.slice(4)}`,
    sequence: 1,
    latitude: 12.9,
    longitude: 80.2,
    speed_kmh: 35,
    heading_deg: 90,
    gps_valid: true,
    fix_time: iso,
    received_at: iso,
    ...overrides,
  }
}

describe('evaluateAlertTransitions', () => {
  it('emits no alerts on the first evaluation for a bus', () => {
    const result = evaluateAlertTransitions({
      buses: { BUS_001: makeReading('BUS_001') },
      busRoutes: { BUS_001: 'OMR Express' },
      prevStatuses: {},
      lastAlertAtByKey: {},
      nowMs: BASE_NOW,
      serverOffsetMs: 0,
    })

    expect(result.alerts).toHaveLength(0)
    expect(result.nextStatuses['BUS_001']).toBe('moving')
  })

  it('emits alerts only on transitions and does not repeat while in the same state', () => {
    // Transition moving -> stale
    const firstStale = evaluateAlertTransitions({
      buses: { BUS_001: makeReading('BUS_001', { gps_valid: false }) },
      busRoutes: { BUS_001: 'OMR Express' },
      prevStatuses: { BUS_001: 'moving' },
      lastAlertAtByKey: {},
      nowMs: BASE_NOW + 5_000,
      serverOffsetMs: 0,
    })

    expect(firstStale.alerts).toHaveLength(1)
    expect(firstStale.alerts[0].type).toBe('stale')
    expect(firstStale.alerts[0].message).toContain('BUS_001')

    // Staying stale must not emit another alert (keep received_at fresh so it stays stale, not offline)
    const t2 = BASE_NOW + 70_000
    const stillStale = evaluateAlertTransitions({
      buses: {
        BUS_001: makeReading('BUS_001', {
          gps_valid: false,
          received_at: new Date(t2).toISOString(),
        }),
      },
      busRoutes: { BUS_001: 'OMR Express' },
      prevStatuses: firstStale.nextStatuses,
      lastAlertAtByKey: firstStale.nextLastAlertAtByKey,
      nowMs: t2,
      serverOffsetMs: 0,
    })

    expect(stillStale.alerts).toHaveLength(0)
  })

  it('emits recovery alert when returning from offline or stale to moving/stopped', () => {
    const recovered = evaluateAlertTransitions({
      buses: { BUS_001: makeReading('BUS_001', { speed_kmh: 0 }) },
      busRoutes: { BUS_001: 'OMR Express' },
      prevStatuses: { BUS_001: 'offline' },
      lastAlertAtByKey: {},
      nowMs: BASE_NOW + 10_000,
      serverOffsetMs: 0,
    })

    expect(recovered.alerts).toHaveLength(1)
    expect(recovered.alerts[0].type).toBe('recovered')
    expect(recovered.alerts[0].message).toBe('BUS_001 is back online')
  })

  it('enforces a 60-second per-bus cooldown against flapping', () => {
    const t1 = BASE_NOW + 5_000
    const first = evaluateAlertTransitions({
      buses: { BUS_001: makeReading('BUS_001', { gps_valid: false }) },
      busRoutes: { BUS_001: 'OMR Express' },
      prevStatuses: { BUS_001: 'moving' },
      lastAlertAtByKey: {},
      nowMs: t1,
      serverOffsetMs: 0,
    })
    expect(first.alerts).toHaveLength(1)

    // Flap back to stale within 60s -> suppressed
    const tFlap = t1 + ALERT_COOLDOWN_MS - 1_000
    const flapped = evaluateAlertTransitions({
      buses: {
        BUS_001: makeReading('BUS_001', {
          gps_valid: false,
          received_at: new Date(tFlap).toISOString(),
        }),
      },
      busRoutes: { BUS_001: 'OMR Express' },
      prevStatuses: { BUS_001: 'moving' },
      lastAlertAtByKey: first.nextLastAlertAtByKey,
      nowMs: tFlap,
      serverOffsetMs: 0,
    })
    expect(flapped.alerts).toHaveLength(0)

    // After 60s cooldown expires -> allowed
    const tAfter = t1 + ALERT_COOLDOWN_MS
    const afterCooldown = evaluateAlertTransitions({
      buses: {
        BUS_001: makeReading('BUS_001', {
          gps_valid: false,
          received_at: new Date(tAfter).toISOString(),
        }),
      },
      busRoutes: { BUS_001: 'OMR Express' },
      prevStatuses: { BUS_001: 'moving' },
      lastAlertAtByKey: first.nextLastAlertAtByKey,
      nowMs: tAfter,
      serverOffsetMs: 0,
    })
    expect(afterCooldown.alerts).toHaveLength(1)
  })

  it('does nothing for overspeed while OVERSPEED_CONFIG is disabled', () => {
    expect(OVERSPEED_CONFIG.enabled).toBe(false)
    expect(OVERSPEED_CONFIG.speedLimitKmh).toBeNull()

    const result = evaluateAlertTransitions({
      buses: { BUS_001: makeReading('BUS_001', { speed_kmh: 150 }) },
      busRoutes: { BUS_001: 'OMR Express' },
      prevStatuses: { BUS_001: 'moving' },
      lastAlertAtByKey: {},
      nowMs: BASE_NOW + 5_000,
      serverOffsetMs: 0,
    })

    expect(result.alerts).toHaveLength(0)
  })

  it('ignores unregistered buses', () => {
    const result = evaluateAlertTransitions({
      buses: { BUS_999: makeReading('BUS_999', { gps_valid: false }) },
      busRoutes: {},
      prevStatuses: { BUS_999: 'moving' },
      lastAlertAtByKey: {},
      nowMs: BASE_NOW + 5_000,
      serverOffsetMs: 0,
    })

    expect(result.alerts).toHaveLength(0)
  })
})
