import * as SecureStore from 'expo-secure-store'
import { DEFAULT_BACKEND_URL, normalizeBackendUrl } from './backendUrl'

const ENDPOINT_KEY = 'sjit_fleet_backend_url'
const TOKEN_STORAGE_KEY = 'sjit_fleet_jwt_token'

export interface AuthSession {
  username: string
  expires_at?: string | null
  access_token?: string | null
}

export class AuthClientError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'AuthClientError'
    this.status = status
  }
}

function extractSessionToken(setCookieHeader: string | null): string | null {
  if (!setCookieHeader) return null
  const match = setCookieHeader.match(/sjit_session=([^;,\s]+)/)
  return match ? match[1] : null
}

export async function getStoredBackendUrl(): Promise<string> {
  const stored = await SecureStore.getItemAsync(ENDPOINT_KEY).catch(() => null)
  return normalizeBackendUrl(stored ?? '') ?? DEFAULT_BACKEND_URL
}

export async function saveBackendUrl(url: string): Promise<void> {
  await SecureStore.setItemAsync(ENDPOINT_KEY, url)
}

export async function getStoredToken(baseUrl: string): Promise<string | null> {
  try {
    const raw = await SecureStore.getItemAsync(TOKEN_STORAGE_KEY)
    if (!raw) return null
    if (!raw.startsWith('{')) return baseUrl === DEFAULT_BACKEND_URL ? raw : null
    const saved: unknown = JSON.parse(raw)
    if (!saved || typeof saved !== 'object' || !('url' in saved) || saved.url !== baseUrl ||
        !('token' in saved) || typeof saved.token !== 'string') return null
    return saved.token
  } catch {
    return null
  }
}

export async function clearStoredToken(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(TOKEN_STORAGE_KEY)
  } catch {
    // ignore cleanup error
  }
}

export async function checkAuthSession(
  baseUrl: string,
): Promise<AuthSession | null> {
  const token = await getStoredToken(baseUrl)
  if (!token) return null

  const response = await fetch(`${baseUrl}/api/auth/me`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  })
  if (response.status === 401) {
    await clearStoredToken()
    return null
  }
  if (!response.ok) {
    throw new AuthClientError(
      `Session check failed (${response.status})`,
      response.status,
    )
  }
  return (await response.json()) as AuthSession
}

export async function loginAdmin(
  baseUrl: string,
  username: string,
  password: string,
): Promise<AuthSession> {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Auth-Mode': 'bearer',
    },
    body: JSON.stringify({ username, password }),
  })
  if (!response.ok) {
    let detail = `Sign in failed (${response.status})`
    try {
      const data = (await response.json()) as { detail?: string }
      if (typeof data.detail === 'string' && data.detail.trim()) {
        detail = data.detail
      }
    } catch {
      // ignore parse error
    }
    throw new AuthClientError(detail, response.status)
  }

  const data = (await response.json()) as AuthSession
  const token =
    (typeof data.access_token === 'string' && data.access_token.trim()
      ? data.access_token.trim()
      : null) ?? extractSessionToken(response.headers.get('set-cookie'))
  if (token) {
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, JSON.stringify({ url: baseUrl, token }))
  }
  return {
    username: data.username,
    expires_at: data.expires_at ?? null,
  }
}

export async function logoutAdmin(baseUrl: string): Promise<void> {
  const token = await getStoredToken(baseUrl)
  try {
    await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    })
  } finally {
    await clearStoredToken()
  }
}
