export type DataSourceMode = 'mock' | 'live'

export const DEFAULT_DATA_SOURCE_MODE: DataSourceMode = 'mock'
export const DEFAULT_REQUEST_TIMEOUT_MS = 10_000
export const WS_TELEMETRY_PATH = '/ws/telemetry'

/**
 * Validates `VITE_DATA_SOURCE` (`mock` | `live`), defaulting to `mock` when
 * unset or empty and throwing a clear error for invalid values.
 */
export function parseDataSourceMode(
  rawMode: string | undefined = import.meta.env.VITE_DATA_SOURCE,
): DataSourceMode {
  if (rawMode === undefined || rawMode.trim() === '') {
    return DEFAULT_DATA_SOURCE_MODE
  }

  const normalized = rawMode.trim().toLowerCase()
  if (normalized === 'mock' || normalized === 'live') {
    return normalized
  }

  throw new Error(
    `Invalid VITE_DATA_SOURCE="${rawMode}". Expected "mock" or "live".`,
  )
}

/**
 * Returns the configured backend API base URL without trailing slashes.
 * Defaults to empty string (same-origin relative paths) when unset.
 */
export function getApiBaseUrl(
  rawBaseUrl: string | undefined = import.meta.env.VITE_API_BASE_URL,
): string {
  if (!rawBaseUrl) {
    return ''
  }
  return rawBaseUrl.trim().replace(/\/+$/, '')
}

/**
 * Joins an API base URL and endpoint path cleanly without duplicate slashes.
 */
export function buildApiUrl(path: string, baseUrl = getApiBaseUrl()): string {
  const normalizedBase = baseUrl.trim().replace(/\/+$/, '')
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  return normalizedBase ? `${normalizedBase}${normalizedPath}` : normalizedPath
}

export interface LocationLike {
  protocol: string
  host: string
}

/**
 * Builds a WebSocket URL for `/ws/telemetry` from the configured API base URL
 * (converting http -> ws, https -> wss) or the current browser origin when
 * configured as a relative path.
 */
export function buildWebSocketUrl(
  path = WS_TELEMETRY_PATH,
  baseUrl = getApiBaseUrl(),
  locationLike: LocationLike | undefined = typeof globalThis.location !==
  'undefined'
    ? globalThis.location
    : undefined,
): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const trimmedBase = baseUrl.trim().replace(/\/+$/, '')

  if (trimmedBase) {
    if (trimmedBase.startsWith('https://')) {
      return `wss://${trimmedBase.slice('https://'.length)}${normalizedPath}`
    }
    if (trimmedBase.startsWith('http://')) {
      return `ws://${trimmedBase.slice('http://'.length)}${normalizedPath}`
    }
    if (
      trimmedBase.startsWith('wss://') ||
      trimmedBase.startsWith('ws://')
    ) {
      return `${trimmedBase}${normalizedPath}`
    }
  }

  if (locationLike?.host) {
    const wsProtocol = locationLike.protocol === 'https:' ? 'wss:' : 'ws:'
    return `${wsProtocol}//${locationLike.host}${normalizedPath}`
  }

  return normalizedPath
}
