export const DEFAULT_REQUEST_TIMEOUT_MS = 10_000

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
