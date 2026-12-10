import { buildApiUrl, getApiBaseUrl } from './apiConfig'

export interface AuthSession {
  username: string
  expires_at?: string | null
}

export class AuthClientError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'AuthClientError'
    this.status = status
  }
}

export async function checkAuthSession(
  baseUrl: string = getApiBaseUrl(),
): Promise<AuthSession | null> {
  const response = await fetch(buildApiUrl('/api/auth/me', baseUrl), {
    method: 'GET',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  if (response.status === 401) {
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
  username: string,
  password: string,
  baseUrl: string = getApiBaseUrl(),
): Promise<AuthSession> {
  const response = await fetch(buildApiUrl('/api/auth/login', baseUrl), {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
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
      // ignore non-JSON error body
    }
    throw new AuthClientError(detail, response.status)
  }
  return (await response.json()) as AuthSession
}

export async function logoutAdmin(
  baseUrl: string = getApiBaseUrl(),
): Promise<void> {
  await fetch(buildApiUrl('/api/auth/logout', baseUrl), {
    method: 'POST',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
}
