import { z } from 'zod'

export const serverTimeSchema = z.iso.datetime({ offset: true })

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
    fix_time: serverTimeSchema,
    received_at: serverTimeSchema,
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

export const busMetadataSchema = z.object({
  bus_id: z.string().min(1),
  registration: z.string().min(1),
  route_name: z.string().min(1),
  device_id: z.string().min(1),
})

export type BusMetadata = z.infer<typeof busMetadataSchema>
export const busMetadataListSchema = z.array(busMetadataSchema)

export const positionsSnapshotEnvelopeSchema = z.object({
  server_time: serverTimeSchema,
  positions: z.array(z.unknown()),
})

export interface LatestPositionsSnapshot {
  server_time: string
  serverTimeMs: number
  positions: TelemetryReading[]
  rejectedCount: number
}

export const wsPositionMessageSchema = z.object({
  type: z.literal('position'),
  data: telemetryReadingSchema,
})

export const wsHeartbeatMessageSchema = z.object({
  type: z.literal('heartbeat'),
  server_time: serverTimeSchema,
})

export const wsMessageSchema = z.discriminatedUnion('type', [
  wsPositionMessageSchema,
  wsHeartbeatMessageSchema,
])

export type WsMessage = z.infer<typeof wsMessageSchema>
