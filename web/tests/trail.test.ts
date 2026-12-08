import { beforeEach, describe, expect, it } from 'vitest'
import { MAX_TRAIL_POINTS, useFleetStore } from '../src/stores/fleetStore'

const BASE_TIME = Date.parse('2026-12-08T05:00:00.000Z')

function makeReading(
  sequence: number,
  overrides: Partial<{
    bus_id: string
    device_id: string
    latitude: number
    longitude: number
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
    latitude: 12.9 + sequence * 0.001,
    longitude: 80.2 + sequence * 0.001,
    speed_kmh: 35,
    heading_deg: 90,
    gps_valid: true,
    fix_time: iso,
    received_at: iso,
    ...overrides,
  }
}

describe('fleetStore trail buffer', () => {
  beforeEach(() => {
    useFleetStore.getState().clear()
  })

  it('caps the trail at 30 points and drops the oldest points', () => {
    const { ingestReading } = useFleetStore.getState()

    for (let i = 1; i <= 35; i += 1) {
      ingestReading(makeReading(i))
    }

    const trail = useFleetStore.getState().trails['BUS_001']
    expect(trail).toHaveLength(MAX_TRAIL_POINTS)
    expect(trail[0]).toEqual([80.2 + 6 * 0.001, 12.9 + 6 * 0.001])
    expect(trail[MAX_TRAIL_POINTS - 1]).toEqual([
      80.2 + 35 * 0.001,
      12.9 + 35 * 0.001,
    ])
  })

  it('never adds invalid, duplicate, out-of-order, or gps_valid:false readings', () => {
    const { ingestReading } = useFleetStore.getState()

    // Accepted initial reading (seq 10)
    ingestReading(makeReading(10))
    expect(useFleetStore.getState().trails['BUS_001']).toHaveLength(1)

    // Invalid schema (latitude out of range)
    ingestReading(makeReading(11, { latitude: 120 }))
    expect(useFleetStore.getState().trails['BUS_001']).toHaveLength(1)

    // Duplicate (same device_id + sequence 10)
    ingestReading(makeReading(10, { latitude: 12.999 }))
    expect(useFleetStore.getState().trails['BUS_001']).toHaveLength(1)

    // Out-of-order (older fix_time than seq 10)
    ingestReading(
      makeReading(12, {
        fix_time: new Date(BASE_TIME + 5 * 5000).toISOString(),
      }),
    )
    expect(useFleetStore.getState().trails['BUS_001']).toHaveLength(1)

    // gps_valid: false
    ingestReading(
      makeReading(13, {
        gps_valid: false,
        latitude: 12.95,
        longitude: 80.25,
      }),
    )
    expect(useFleetStore.getState().trails['BUS_001']).toHaveLength(1)
    expect(useFleetStore.getState().buses['BUS_001'].gps_valid).toBe(false)
    // Position should not have moved on gps_valid: false
    expect(useFleetStore.getState().buses['BUS_001'].latitude).toBe(
      12.9 + 10 * 0.001,
    )
  })

  it('clears the trail per bus when requested', () => {
    const { ingestReading, clearTrail } = useFleetStore.getState()

    ingestReading(makeReading(1, { bus_id: 'BUS_001', device_id: 'DEV_001' }))
    ingestReading(makeReading(1, { bus_id: 'BUS_002', device_id: 'DEV_002' }))

    expect(useFleetStore.getState().trails['BUS_001']).toHaveLength(1)
    expect(useFleetStore.getState().trails['BUS_002']).toHaveLength(1)

    clearTrail('BUS_001')

    expect(useFleetStore.getState().trails['BUS_001']).toBeUndefined()
    expect(useFleetStore.getState().trails['BUS_002']).toHaveLength(1)
  })
})
