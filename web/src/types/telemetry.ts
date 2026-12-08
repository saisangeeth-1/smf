import { z } from 'zod'

export const serverTimeSchema = z.iso.datetime({ offset: true })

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

/**
 * Bus metadata item returned by `GET /api/buses` (API-CONTRACT.md section 3).
 */
export const busMetadataSchema = z.object({
  bus_id: z.string().min(1),
  registration: z.string().min(1),
  route_name: z.string().min(1),
  device_id: z.string().min(1),
})

export type BusMetadata = z.infer<typeof busMetadataSchema>

export const busMetadataListSchema = z.array(busMetadataSchema)

/**
 * Envelope schema for `GET /api/positions/latest` (API-CONTRACT.md section 3).
 * Individual entries in `positions` are validated separately so one bad record
 * never drops the rest of the fleet snapshot.
 */
export const positionsSnapshotEnvelopeSchema = z.object({
  server_time: serverTimeSchema,
  positions: z.array(z.unknown()),
})

export type PositionsSnapshotEnvelope = z.infer<
  typeof positionsSnapshotEnvelopeSchema
>

export interface LatestPositionsSnapshot {
  server_time: string
  serverTimeMs: number
  positions: TelemetryReading[]
  rejectedCount: number
}

/**
 * WebSocket `position` message (API-CONTRACT.md section 4).
 */
export const wsPositionMessageSchema = z.object({
  type: z.literal('position'),
  data: telemetryReadingSchema,
})

/**
 * WebSocket `heartbeat` message (API-CONTRACT.md section 4).
 */
export const wsHeartbeatMessageSchema = z.object({
  type: z.literal('heartbeat'),
  server_time: serverTimeSchema,
})

export const wsMessageSchema = z.discriminatedUnion('type', [
  wsPositionMessageSchema,
  wsHeartbeatMessageSchema,
])

export type WsPositionMessage = z.infer<typeof wsPositionMessageSchema>
export type WsHeartbeatMessage = z.infer<typeof wsHeartbeatMessageSchema>
export type WsMessage = z.infer<typeof wsMessageSchema>
