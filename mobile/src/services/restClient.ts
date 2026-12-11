import {
  busMetadataListSchema,
  positionsSnapshotEnvelopeSchema,
  telemetryReadingSchema,
  type BusMetadata,
  type LatestPositionsSnapshot,
  type TelemetryReading,
} from '../types/telemetry'
import { getStoredToken } from './authClient'

export class ApiClientError extends Error {
  readonly status?: number
  constructor(message: string, status?: number) {
    super(message)
    this.name = 'ApiClientError'
    this.status = status
  }
}

async function fetchJson(
  baseUrl: string,
  path: string,
  signal?: AbortSignal,
): Promise<unknown> {
  const token = await getStoredToken(baseUrl)
  const controller = new AbortController()
  const onAbort = () => controller.abort()
  if (signal?.aborted) controller.abort()
  else signal?.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => controller.abort(), 10_000)

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: controller.signal,
    })
    if (!response.ok) {
      throw new ApiClientError(
        `HTTP ${response.status} for ${path}`,
        response.status,
      )
    }
    return await response.json()
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

export async function fetchBuses(
  baseUrl: string,
  signal?: AbortSignal,
): Promise<BusMetadata[]> {
  const json = await fetchJson(baseUrl, '/api/buses', signal)
  const parsed = busMetadataListSchema.safeParse(json)
  if (!parsed.success) {
    throw new ApiClientError('Invalid /api/buses payload')
  }
  return parsed.data
}

export async function fetchLatestPositions(
  baseUrl: string,
  signal?: AbortSignal,
): Promise<LatestPositionsSnapshot> {
  const json = await fetchJson(baseUrl, '/api/positions/latest', signal)
  const envelope = positionsSnapshotEnvelopeSchema.safeParse(json)
  if (!envelope.success) {
    throw new ApiClientError('Invalid /api/positions/latest envelope')
  }

  const positions: TelemetryReading[] = []
  let rejectedCount = 0
  for (const item of envelope.data.positions) {
    const parsed = telemetryReadingSchema.safeParse(item)
    if (parsed.success) {
      positions.push(parsed.data)
    } else {
      rejectedCount += 1
    }
  }

  return {
    server_time: envelope.data.server_time,
    serverTimeMs: Date.parse(envelope.data.server_time),
    positions,
    rejectedCount,
  }
}
