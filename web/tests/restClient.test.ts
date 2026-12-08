import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildApiUrl, getApiBaseUrl } from '../src/services/apiConfig'
import { ApiClientError, createRestClient } from '../src/services/restClient'

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const VALID_READING = {
  schema_version: 1,
  bus_id: 'BUS_012',
  device_id: 'DEV_012',
  sequence: 1251,
  latitude: 12.8705,
  longitude: 80.2257,
  speed_kmh: 42.5,
  heading_deg: 135,
  gps_valid: true,
  fix_time: '2026-12-08T04:30:00Z',
  received_at: '2026-12-08T04:30:01Z',
}

describe('apiConfig', () => {
  it('constructs API URLs cleanly across empty, trailing-slash, and bare base URLs', () => {
    expect(getApiBaseUrl(undefined)).toBe('')
    expect(getApiBaseUrl('  https://fleet.example.edu/  ')).toBe(
      'https://fleet.example.edu',
    )

    expect(buildApiUrl('/api/buses', '')).toBe('/api/buses')
    expect(buildApiUrl('api/buses', '')).toBe('/api/buses')
    expect(buildApiUrl('/api/buses', 'https://fleet.example.edu/')).toBe(
      'https://fleet.example.edu/api/buses',
    )
    expect(buildApiUrl('api/positions/latest', 'http://localhost:8080')).toBe(
      'http://localhost:8080/api/positions/latest',
    )
  })
})

describe('restClient', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('checks backend liveness via GET /api/health without assuming a body', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, { status: 204 }),
    )
    const client = createRestClient({
      baseUrl: 'http://localhost:8080',
      fetchFn: fetchMock,
    })

    await expect(client.checkHealth()).resolves.toBeUndefined()
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:8080/api/health',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('retrieves and validates bus metadata from GET /api/buses', async () => {
    const busesPayload = [
      {
        bus_id: 'BUS_012',
        registration: 'TN-00-XX-0000',
        route_name: 'Route 12',
        device_id: 'DEV_012',
      },
    ]
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(makeJsonResponse(busesPayload))
    const client = createRestClient({
      baseUrl: 'http://localhost:8080',
      fetchFn: fetchMock,
    })

    const buses = await client.getBuses()
    expect(buses).toEqual(busesPayload)
  })

  it('retrieves latest positions snapshot and parses server_time', async () => {
    const serverTime = '2026-12-08T04:30:05Z'
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeJsonResponse({
        server_time: serverTime,
        positions: [VALID_READING],
      }),
    )
    const client = createRestClient({ fetchFn: fetchMock })

    const snapshot = await client.getLatestPositions()
    expect(snapshot.server_time).toBe(serverTime)
    expect(snapshot.serverTimeMs).toBe(Date.parse(serverTime))
    expect(snapshot.positions).toHaveLength(1)
    expect(snapshot.positions[0].bus_id).toBe('BUS_012')
    expect(snapshot.rejectedCount).toBe(0)
  })

  it('drops invalid telemetry entries in snapshot without failing valid entries', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeJsonResponse({
        server_time: '2026-12-08T04:30:05Z',
        positions: [
          VALID_READING,
          { ...VALID_READING, bus_id: 'BUS_BAD', latitude: 999 },
        ],
      }),
    )
    const client = createRestClient({ fetchFn: fetchMock })

    const snapshot = await client.getLatestPositions()
    expect(snapshot.positions).toHaveLength(1)
    expect(snapshot.positions[0].bus_id).toBe('BUS_012')
    expect(snapshot.rejectedCount).toBe(1)
    expect(warnSpy).toHaveBeenCalledTimes(1)
  })

  it('throws VALIDATION_ERROR when required envelope or bus fields are missing', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeJsonResponse({ positions: [VALID_READING] }),
    )
    const client = createRestClient({ fetchFn: fetchMock })

    await expect(client.getLatestPositions()).rejects.toMatchObject({
      name: 'ApiClientError',
      code: 'VALIDATION_ERROR',
    })

    fetchMock.mockResolvedValueOnce(
      makeJsonResponse([{ bus_id: 'BUS_012' }]),
    )
    await expect(client.getBuses()).rejects.toMatchObject({
      name: 'ApiClientError',
      code: 'VALIDATION_ERROR',
    })
  })

  it('throws INVALID_JSON on malformed JSON responses', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('{not valid json', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    const client = createRestClient({ fetchFn: fetchMock })

    await expect(client.getBuses()).rejects.toMatchObject({
      name: 'ApiClientError',
      code: 'INVALID_JSON',
    })
  })

  it('throws HTTP_ERROR with status code on non-2xx responses', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('Service Unavailable', { status: 503 }))
    const client = createRestClient({ fetchFn: fetchMock })

    await expect(client.getLatestPositions()).rejects.toMatchObject({
      name: 'ApiClientError',
      code: 'HTTP_ERROR',
      status: 503,
    })
  })

  it('throws NETWORK_ERROR when fetch rejects due to network failure', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError('Failed to fetch'))
    const client = createRestClient({ fetchFn: fetchMock })

    await expect(client.checkHealth()).rejects.toMatchObject({
      name: 'ApiClientError',
      code: 'NETWORK_ERROR',
    })
  })

  it('throws TIMEOUT_ERROR when request exceeds timeoutMs', async () => {
    vi.useFakeTimers()

    const fetchMock = vi.fn<typeof fetch>((_input, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted', 'AbortError'))
        })
      })
    })
    const client = createRestClient({ timeoutMs: 2000, fetchFn: fetchMock })

    const promise = client.getLatestPositions()
    const assertion = expect(promise).rejects.toMatchObject({
      name: 'ApiClientError',
      code: 'TIMEOUT_ERROR',
    })

    await vi.advanceTimersByTimeAsync(2000)
    await assertion
  })

  it('throws ABORTED when cancelled externally via AbortController', async () => {
    const externalController = new AbortController()
    const fetchMock = vi.fn<typeof fetch>((_input, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted', 'AbortError'))
        })
      })
    })
    const client = createRestClient({ fetchFn: fetchMock })

    const promise = client.getBuses({ signal: externalController.signal })
    externalController.abort()

    await expect(promise).rejects.toBeInstanceOf(ApiClientError)
    await expect(promise).rejects.toMatchObject({ code: 'ABORTED' })
  })
})
