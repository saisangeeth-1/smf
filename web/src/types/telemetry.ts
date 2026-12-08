import { z } from 'zod'

/**
 * Zod schema for a backend-enriched telemetry reading (REST snapshot item or
 * WebSocket `position.data` payload) as defined in API-CONTRACT.md.
 */
export const telemetryReadingSchema = z
  .object({
    schema_version: z.number().int(),
    bus_id: z.string().min(1),
    device_id: z.string().min(1),
    sequence: z.number().int().nonnegative(),
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    speed_kmh: z.number().finite().min(0).max(200),
    heading_deg: z.number().finite().min(0).max(360),
    gps_valid: z.boolean(),
    fix_time: z.iso.datetime({ offset: true }),
    received_at: z.iso.datetime({ offset: true }),
    satellites: z.number().int().nonnegative().optional(),
    hdop: z.number().finite().nonnegative().optional(),
    battery_v: z.number().finite().optional(),
    signal_rssi: z.number().finite().optional(),
  })
  .refine((data) => !(data.latitude === 0 && data.longitude === 0), {
    message: 'Coordinates cannot both be 0',
    path: ['latitude'],
  })

export type TelemetryReading = z.infer<typeof telemetryReadingSchema>
