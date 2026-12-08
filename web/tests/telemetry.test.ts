import { describe, expect, it } from 'vitest'
import { telemetryReadingSchema } from '../src/types/telemetry'

const validReading = {
  schema_version: 1,
  bus_id: 'BUS_012',
  device_id: 'DEV_012',
  sequence: 1251,
  latitude: 12.8705,
  longitude: 80.2257,
  speed_kmh: 42.5,
  heading_deg: 135,
  gps_valid: true,
  fix_time: '2026-12-08T04:30:00Z',
  received_at: '2026-12-08T04:30:01Z',
}

describe('telemetryReadingSchema', () => {
  it('accepts a valid telemetry message', () => {
    const result = telemetryReadingSchema.safeParse(validReading)
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.bus_id).toBe('BUS_012')
      expect(result.data.heading_deg).toBe(135)
    }
  })

  it('rejects out-of-range latitude', () => {
    const tooHigh = telemetryReadingSchema.safeParse({
      ...validReading,
      latitude: 91,
    })
    const tooLow = telemetryReadingSchema.safeParse({
      ...validReading,
      latitude: -90.5,
    })
    expect(tooHigh.success).toBe(false)
    expect(tooLow.success).toBe(false)
  })

  it('rejects bad heading outside 0..360', () => {
    const negative = telemetryReadingSchema.safeParse({
      ...validReading,
      heading_deg: -1,
    })
    const over360 = telemetryReadingSchema.safeParse({
      ...validReading,
      heading_deg: 361,
    })
    expect(negative.success).toBe(false)
    expect(over360.success).toBe(false)
  })

  it('rejects a message missing a required field', () => {
    const { received_at: _, ...withoutReceivedAt } = validReading
    void _
    const result = telemetryReadingSchema.safeParse(withoutReceivedAt)
    expect(result.success).toBe(false)
  })
})
