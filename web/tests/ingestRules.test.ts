import { beforeEach, describe, expect, it } from 'vitest'
import { useFleetStore } from '../src/stores/fleetStore'
import { evaluateIngest } from '../src/stores/ingestRules'

const BASE_TIME = Date.parse('2026-12-08T05:00:00.000Z')

function makeReading(
  sequence: number,
  overrides: Partial<{
    bus_id: string
    device_id: string
    latitude: number
    longitude: number
    heading_deg: number
    speed_kmh: number
    gps_valid: boolean
    fix_time: string
    received_at: string
  }> = {},
) {
  const iso = new Date(BASE_TIME + sequence * 5000).toISOString()
  return {
    schema_version: 1,
    bus_id: 'BUS_001',
    device_id: 'DEV_001',
    sequence,
    latitude: 12.9 + sequence * 0.0005,
    longitude: 80.2 + sequence * 0.0005,
    speed_kmh: 35,
    heading_deg: 90,
    gps_valid: true,
    fix_time: iso,
    received_at: iso,
    ...overrides,
  }
}

describe('ingestRules and fleetStore', () => {
  beforeEach(() => {
    useFleetStore.getState().clear()
    useFleetStore.getState().setBusRoutes({ BUS_001: 'OMR Express' })
  })

  it('rejects duplicate device_id + sequence and increments duplicate counter', () => {
    const { ingestReading } = useFleetStore.getState()
    ingestReading(makeReading(10))
    ingestReading(makeReading(10, { latitude: 12.95 }))

    const state = useFleetStore.getState()
    expect(state.counters.duplicate).toBe(1)
    expect(state.buses['BUS_001'].latitude).toBe(12.9 + 10 * 0.0005)
    expect(state.trails['BUS_001']).toHaveLength(1)
  })

  it('rejects older fix_time (out-of-order) and increments outOfOrder counter', () => {
    const { ingestReading } = useFleetStore.getState()
    ingestReading(makeReading(20))
    ingestReading(
      makeReading(21, {
        fix_time: new Date(BASE_TIME + 15 * 5000).toISOString(),
      }),
    )

    const state = useFleetStore.getState()
    expect(state.counters.outOfOrder).toBe(1)
    expect(state.buses['BUS_001'].sequence).toBe(20)
    expect(state.trails['BUS_001']).toHaveLength(1)
  })

  it('accepts device reboot with low sequence when fix_time is newer', () => {
    const { ingestReading } = useFleetStore.getState()
    ingestReading(makeReading(500))

    // Device reboots: sequence restarts at 1, but fix_time is newer than seq 500
    const rebootReading = makeReading(1, {
      fix_time: new Date(BASE_TIME + 505 * 5000).toISOString(),
      received_at: new Date(BASE_TIME + 505 * 5000).toISOString(),
      latitude: 12.95,
      longitude: 80.25,
    })
    ingestReading(rebootReading)

    const state = useFleetStore.getState()
    expect(state.buses['BUS_001'].sequence).toBe(1)
    expect(state.buses['BUS_001'].latitude).toBe(12.95)
    expect(state.trails['BUS_001']).toHaveLength(2)
    expect(state.counters.duplicate).toBe(0)
    expect(state.counters.outOfOrder).toBe(0)
  })

  it('keeps last valid position and adds no trail point when gps_valid is false', () => {
    const { ingestReading } = useFleetStore.getState()
    ingestReading(makeReading(10, { latitude: 12.91, longitude: 80.21 }))

    const newerTime = new Date(BASE_TIME + 11 * 5000).toISOString()
    ingestReading(
      makeReading(11, {
        gps_valid: false,
        latitude: 13.05,
        longitude: 80.35,
        fix_time: newerTime,
        received_at: newerTime,
      }),
    )

    const state = useFleetStore.getState()
    expect(state.counters.gpsInvalid).toBe(1)
    expect(state.buses['BUS_001'].gps_valid).toBe(false)
    expect(state.buses['BUS_001'].received_at).toBe(newerTime)
    expect(state.buses['BUS_001'].latitude).toBe(12.91)
    expect(state.buses['BUS_001'].longitude).toBe(80.21)
    expect(state.trails['BUS_001']).toHaveLength(1)
  })

  it('accepts an unknown bus_id so the UI can display it as Unregistered', () => {
    const { ingestReading } = useFleetStore.getState()
    ingestReading(
      makeReading(1, { bus_id: 'BUS_999', device_id: 'DEV_999' }),
    )

    const state = useFleetStore.getState()
    expect(state.buses['BUS_999']).toBeDefined()
    expect(state.busRoutes['BUS_999'] ?? 'Unregistered').toBe('Unregistered')
  })

  it('counts invalid Zod messages in evaluateIngest and store', () => {
    const decision = evaluateIngest({ bus_id: 'BUS_001' }, undefined)
    expect(decision.status).toBe('rejected')
    if (decision.status === 'rejected') {
      expect(decision.reason).toBe('invalid')
    }

    useFleetStore.getState().ingestReading({ bus_id: 'BUS_001' })
    expect(useFleetStore.getState().counters.invalid).toBe(1)
  })

  it('recovers coordinates and trail updates once gps_valid returns true', () => {
    const { ingestReading } = useFleetStore.getState()
    ingestReading(makeReading(10, { latitude: 12.91, longitude: 80.21 }))
    ingestReading(
      makeReading(11, {
        gps_valid: false,
        latitude: 13.05,
        longitude: 80.35,
      }),
    )
    expect(useFleetStore.getState().trails['BUS_001']).toHaveLength(1)

    ingestReading(
      makeReading(12, {
        gps_valid: true,
        latitude: 12.92,
        longitude: 80.22,
      }),
    )
    const state = useFleetStore.getState()
    expect(state.buses['BUS_001'].gps_valid).toBe(true)
    expect(state.buses['BUS_001'].latitude).toBe(12.92)
    expect(state.trails['BUS_001']).toHaveLength(2)
  })

  it('treats exact device_id + sequence reuse with newer fix_time as duplicate per current contract', () => {
    const { ingestReading } = useFleetStore.getState()
    ingestReading(makeReading(1))
    ingestReading(
      makeReading(1, {
        fix_time: new Date(BASE_TIME + 20 * 5000).toISOString(),
        received_at: new Date(BASE_TIME + 20 * 5000).toISOString(),
        latitude: 12.99,
      }),
    )

    const state = useFleetStore.getState()
    expect(state.counters.duplicate).toBe(1)
    expect(state.buses['BUS_001'].latitude).toBe(12.9 + 5000 * 0.0005 / 5000)
  })
})
