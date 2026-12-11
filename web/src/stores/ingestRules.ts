import { telemetryReadingSchema, type TelemetryReading } from '../types/telemetry'

export interface IngestCounters {
  accepted: number
  invalid: number
  duplicate: number
  outOfOrder: number
  gpsInvalid: number
}

export type IngestDecision =
  | {
      status: 'rejected'
      reason: 'invalid' | 'duplicate' | 'outOfOrder'
      issues?: unknown
    }
  | {
      status: 'accepted'
      reading: TelemetryReading
      addToTrail: boolean
      gpsInvalid: boolean
    }

/**
 * Pure ingest decision for both latest bus position and trail buffer.
 *
 * Ordering uses `fix_time` as the primary key so device reboots (which reset
 * `sequence` to a low number) are still accepted when `fix_time` is newer.
 * `sequence` + `device_id` is used only for exact-duplicate detection.
 */
export function evaluateIngest(
  raw: unknown,
  existing: TelemetryReading | undefined,
): IngestDecision {
  const parsed = telemetryReadingSchema.safeParse(raw)
  if (!parsed.success) {
    return {
      status: 'rejected',
      reason: 'invalid',
      issues: parsed.error.issues,
    }
  }

  const reading = parsed.data

  if (
    existing &&
    existing.device_id === reading.device_id &&
    existing.sequence === reading.sequence
  ) {
    return { status: 'rejected', reason: 'duplicate' }
  }

  if (existing) {
    const fixOrder = Date.parse(reading.fix_time) - Date.parse(existing.fix_time)
    if (fixOrder < 0 || (fixOrder === 0 &&
        Date.parse(reading.received_at) < Date.parse(existing.received_at))) {
      return { status: 'rejected', reason: 'outOfOrder' }
    }
  }

  if (!reading.gps_valid) {
    const preservedPositionReading: TelemetryReading = existing
      ? {
          ...reading,
          latitude: existing.latitude,
          longitude: existing.longitude,
          heading_deg: existing.heading_deg,
        }
      : reading

    return {
      status: 'accepted',
      reading: preservedPositionReading,
      addToTrail: false,
      gpsInvalid: true,
    }
  }

  return {
    status: 'accepted',
    reading,
    addToTrail: true,
    gpsInvalid: false,
  }
}
