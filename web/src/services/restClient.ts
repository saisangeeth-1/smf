import {
  busMetadataListSchema,
  positionsSnapshotEnvelopeSchema,
  telemetryReadingSchema,
  type BusMetadata,
  type LatestPositionsSnapshot,
  type TelemetryReading,
} from '../types/telemetry'
import {
  buildApiUrl,
  DEFAULT_REQUEST_TIMEOUT_MS,
  getApiBaseUrl,
} from './apiConfig'

export type ApiClientErrorCode =
  | 'HTTP_ERROR'
  | 'NETWORK_ERROR'
  | 'TIMEOUT_ERROR'
  | 'ABORTED'
  | 'INVALID_JSON'
  | 'VALIDATION_ERROR'

export class ApiClientError extends Error {
  readonly code: ApiClientErrorCode
  readonly status?: number
  readonly details?: unknown

  constructor(
    message: string,
    code: ApiClientErrorCode,
    options?: { status?: number; details?: unknown },
  ) {
    super(message)
    this.name = 'ApiClientError'
    this.code = code
    this.status = options?.status
    this.details = options?.details
  }
}

export interface RestClientOptions {
  baseUrl?: string
  timeoutMs?: number
  fetchFn?: typeof fetch
}

export interface RequestOptions {
  signal?: AbortSignal
  timeoutMs?: number
}

export interface FleetRestClient {
  checkHealth(options?: RequestOptions): Promise<void>
  getBuses(options?: RequestOptions): Promise<BusMetadata[]>
  getLatestPositions(options?: RequestOptions): Promise<LatestPositionsSnapshot>
}

export function createRestClient(
  clientOptions: RestClientOptions = {},
): FleetRestClient {
  const baseUrl = clientOptions.baseUrl ?? getApiBaseUrl()
  const defaultTimeoutMs =
    clientOptions.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
  const fetchImpl = clientOptions.fetchFn ?? globalThis.fetch

  async function requestResponse(
    path: string,
    reqOptions: RequestOptions = {},
  ): Promise<Response> {
    if (reqOptions.signal?.aborted) {
      throw new ApiClientError('Request was cancelled', 'ABORTED')
    }

    const timeoutMs = reqOptions.timeoutMs ?? defaultTimeoutMs
    const controller = new AbortController()
    let didTimeout = false

    const onExternalAbort = () => {
      controller.abort()
    }
    reqOptions.signal?.addEventListener('abort', onExternalAbort, { once: true })

    const timeoutId = setTimeout(() => {
      didTimeout = true
      controller.abort()
    }, timeoutMs)

    const url = buildApiUrl(path, baseUrl)

    try {
      const response = await fetchImpl(url, {
        method: 'GET',
        credentials: 'include',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      })

      if (!response.ok) {
        throw new ApiClientError(
          `HTTP ${response.status} ${response.statusText || 'Error'} for ${path}`,
          'HTTP_ERROR',
          { status: response.status },
        )
      }

      return response
    } catch (error) {
      if (error instanceof ApiClientError) {
        throw error
      }
      if (didTimeout) {
        throw new ApiClientError(
          `Request timed out after ${timeoutMs} ms for ${path}`,
          'TIMEOUT_ERROR',
        )
      }
      if (
        reqOptions.signal?.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        throw new ApiClientError(`Request cancelled for ${path}`, 'ABORTED')
      }
      throw new ApiClientError(
        `Network error while requesting ${path}`,
        'NETWORK_ERROR',
        { details: error },
      )
    } finally {
      clearTimeout(timeoutId)
      reqOptions.signal?.removeEventListener('abort', onExternalAbort)
    }
  }

  async function requestJson(
    path: string,
    reqOptions?: RequestOptions,
  ): Promise<unknown> {
    const response = await requestResponse(path, reqOptions)
    try {
      return await response.json()
    } catch (error) {
      throw new ApiClientError(
        `Invalid JSON response from ${path}`,
        'INVALID_JSON',
        { details: error },
      )
    }
  }

  return {
    async checkHealth(options?: RequestOptions): Promise<void> {
      await requestResponse('/api/health', options)
    },

    async getBuses(options?: RequestOptions): Promise<BusMetadata[]> {
      const json = await requestJson('/api/buses', options)
      const parsed = busMetadataListSchema.safeParse(json)
      if (!parsed.success) {
        throw new ApiClientError(
          'Invalid bus metadata response from /api/buses',
          'VALIDATION_ERROR',
          { details: parsed.error.issues },
        )
      }
      return parsed.data
    },

    async getLatestPositions(
      options?: RequestOptions,
    ): Promise<LatestPositionsSnapshot> {
      const json = await requestJson('/api/positions/latest', options)
      const envelope = positionsSnapshotEnvelopeSchema.safeParse(json)
      if (!envelope.success) {
        throw new ApiClientError(
          'Invalid snapshot envelope from /api/positions/latest',
          'VALIDATION_ERROR',
          { details: envelope.error.issues },
        )
      }

      const validPositions: TelemetryReading[] = []
      let rejectedCount = 0

      for (const entry of envelope.data.positions) {
        const parsedEntry = telemetryReadingSchema.safeParse(entry)
        if (parsedEntry.success) {
          validPositions.push(parsedEntry.data)
        } else {
          rejectedCount += 1
          console.warn(
            'Dropped invalid telemetry entry from /api/positions/latest:',
            parsedEntry.error.issues,
          )
        }
      }

      return {
        server_time: envelope.data.server_time,
        serverTimeMs: Date.parse(envelope.data.server_time),
        positions: validPositions,
        rejectedCount,
      }
    },
  }
}
