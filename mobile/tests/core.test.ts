import { describe, expect, it } from 'vitest'
import {
  interpolateHeading,
  shortestAngleDelta,
  stepMarkerSmoother,
  type MarkerAnimationState,
} from '../src/maps/markerSmoother'
import { evaluateIngest } from '../src/stores/ingestRules'
import { evaluateAlertTransitions } from '../src/utils/alerts'
import { normalizeBackendUrl } from '../src/services/backendUrl'
import { computeBusStatus } from '../src/utils/status'

const NOW = Date.parse('2026-12-10T10:00:00.000Z')

const makeReading = (overrides: Record<string, unknown> = {}) => ({
  schema_version: 1,
  bus_id: 'BUS_001',
  device_id: 'DEV_001',
  sequence: 1,
  latitude: 12.9,
  longitude: 80.22,
  speed_kmh: 28,
  heading_deg: 90,
  gps_valid: true,
  fix_time: '2026-12-10T09:59:58.000Z',
  received_at: '2026-12-10T09:59:59.000Z',
  ...overrides,
})

describe('mobile core telemetry & status logic', () => {
  it('requires HTTPS away from the loopback interface', () => {
    expect(normalizeBackendUrl('http://127.0.0.1:8000/')).toBe('http://127.0.0.1:8000')
    expect(normalizeBackendUrl('https://fleet.example')).toBe('https://fleet.example')
    expect(normalizeBackendUrl('http://192.168.0.20:8000')).toBeNull()
    expect(normalizeBackendUrl('https://user:secret@fleet.example')).toBeNull()
  })

  it('treats enrollment without a reading as offline', () => {
    expect(computeBusStatus(undefined, NOW)).toBe('offline')
  })

  it('rejects an older same-epoch heartbeat and accepts a fresh fix with a reset sequence', () => {
    const last = evaluateIngest(makeReading({ sequence: 30 }), undefined)
    if (last.status !== 'accepted') throw new Error('expected accepted position')
    expect(evaluateIngest(makeReading({
      sequence: 29, gps_valid: false, received_at: '2026-12-10T09:59:58.000Z',
    }), last.reading)).toEqual({ status: 'rejected', reason: 'outOfOrder' })
    expect(evaluateIngest(makeReading({ fix_time: '2026-12-10T10:00:00.000Z' }), last.reading).status).toBe('accepted')
  })

  it('computeBusStatus enforces dual-clock thresholds', () => {
    expect(computeBusStatus(makeReading(), NOW, 0)).toBe('moving')
    expect(computeBusStatus(makeReading({ speed_kmh: 2 }), NOW, 0)).toBe('stopped')
    expect(computeBusStatus(makeReading({ gps_valid: false }), NOW, 0)).toBe('stale')
    expect(
      computeBusStatus(makeReading({ fix_time: '2026-12-10T09:59:40.000Z' }), NOW, 0),
    ).toBe('stale')
    expect(
      computeBusStatus(makeReading({ received_at: '2026-12-10T09:58:50.000Z' }), NOW, 0),
    ).toBe('offline')
  })

  it('evaluateIngest handles duplicates, out-of-order, and gps_valid=false preservation', () => {
    const first = evaluateIngest(makeReading(), undefined)
    expect(first.status).toBe('accepted')
    if (first.status !== 'accepted') throw new Error('expected accepted')

    expect(evaluateIngest(makeReading(), first.reading)).toEqual({
      status: 'rejected',
      reason: 'duplicate',
    })
    expect(
      evaluateIngest(
        makeReading({ sequence: 2, fix_time: '2026-12-10T09:59:50.000Z' }),
        first.reading,
      ),
    ).toEqual({ status: 'rejected', reason: 'outOfOrder' })

    const gpsLoss = evaluateIngest(
      makeReading({
        sequence: 3,
        gps_valid: false,
        latitude: 13.5,
        longitude: 80.9,
        fix_time: '2026-12-10T10:00:00.000Z',
      }),
      first.reading,
    )
    expect(gpsLoss.status).toBe('accepted')
    if (gpsLoss.status === 'accepted') {
      expect(gpsLoss.reading.latitude).toBe(12.9)
      expect(gpsLoss.reading.longitude).toBe(80.22)
      expect(gpsLoss.addToTrail).toBe(false)
    }
  })

  it('evaluateAlertTransitions emits alerts on status transitions with cooldown', () => {
    const r = makeReading()
    const first = evaluateAlertTransitions({
      buses: { BUS_001: r },
      busRoutes: { BUS_001: 'OMR Express' },
      prevStatuses: {},
      lastAlertAtByKey: {},
      nowMs: NOW,
      serverOffsetMs: 0,
    })
    expect(first.alerts.length).toBe(0)

    const stale = evaluateAlertTransitions({
      buses: { BUS_001: { ...r, gps_valid: false } },
      busRoutes: { BUS_001: 'OMR Express' },
      prevStatuses: first.nextStatuses,
      lastAlertAtByKey: first.nextLastAlertAtByKey,
      nowMs: NOW + 1000,
      serverOffsetMs: 0,
    })
    expect(stale.alerts.length).toBe(1)
    expect(stale.alerts[0].type).toBe('stale')
  })

  it('markerSmoother uses shortest-path heading and skips stale/offline extrapolation', () => {
    expect(shortestAngleDelta(350, 10)).toBe(20)
    expect(shortestAngleDelta(10, 350)).toBe(-20)
    expect(interpolateHeading(350, 10, 0.5)).toBe(0)

    const states = new Map<string, MarkerAnimationState>()
    const res = stepMarkerSmoother(
      states,
      [
        {
          bus_id: 'BUS_001',
          longitude: 80.22,
          latitude: 12.9,
          heading_deg: 350,
          fix_time: '2026-12-10T10:00:00.000Z',
          status: 'stale',
        },
      ],
      NOW,
      false,
    )
    expect(res.get('BUS_001')).toEqual({ lon: 80.22, lat: 12.9, heading: 350 })
  })
})
