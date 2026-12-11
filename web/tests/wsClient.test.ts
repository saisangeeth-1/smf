import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildWebSocketUrl } from '../src/services/apiConfig'
import {
  createWsClient,
  type WebSocketLike,
  type WsConnectionState,
} from '../src/services/wsClient'
import type {
  LatestPositionsSnapshot,
  TelemetryReading,
} from '../src/types/telemetry'

class MockWebSocket implements WebSocketLike {
  readyState = 0
  onopen: ((ev: Event) => unknown) | null = null
  onmessage: ((ev: MessageEvent) => unknown) | null = null
  onerror: ((ev: Event) => unknown) | null = null
  onclose: ((ev: CloseEvent) => unknown) | null = null
  closed = false

  constructor(readonly url: string) {}

  open(): void {
    this.readyState = 1
    this.onopen?.({} as Event)
  }

  receive(payload: unknown): void {
    this.onmessage?.({
      data: typeof payload === 'string' ? payload : JSON.stringify(payload),
    } as MessageEvent)
  }

  triggerError(): void {
    this.onerror?.({} as Event)
  }

  close(): void {
    this.closed = true
    this.readyState = 3
    this.onclose?.({ code: 1000, wasClean: true } as CloseEvent)
  }

  drop(): void {
    this.readyState = 3
    this.onclose?.({ code: 1006, wasClean: false } as CloseEvent)
  }
}

const VALID_READING: TelemetryReading = {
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

function makeSnapshot(
  readings: TelemetryReading[] = [VALID_READING],
): LatestPositionsSnapshot {
  return {
    server_time: '2026-12-08T04:30:05Z',
    serverTimeMs: Date.parse('2026-12-08T04:30:05Z'),
    positions: readings,
    rejectedCount: 0,
  }
}

describe('buildWebSocketUrl', () => {
  it('converts http/https base URLs and handles relative URLs', () => {
    expect(buildWebSocketUrl('/ws/telemetry', 'http://localhost:8080/')).toBe(
      'ws://localhost:8080/ws/telemetry',
    )
    expect(buildWebSocketUrl('/ws/telemetry', 'https://fleet.example.edu')).toBe(
      'wss://fleet.example.edu/ws/telemetry',
    )
    expect(
      buildWebSocketUrl('/ws/telemetry', '', {
        protocol: 'https:',
        host: 'dashboard.local:5173',
      }),
    ).toBe('wss://dashboard.local:5173/ws/telemetry')
    expect(
      buildWebSocketUrl('ws/telemetry', '', {
        protocol: 'http:',
        host: 'localhost:5173',
      }),
    ).toBe('ws://localhost:5173/ws/telemetry')
  })
})

describe('wsClient', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it.each([[4401, 401], [4403, 403]])('stops retries for close code %d', (code, status) => {
    const ws = new MockWebSocket('ws://localhost')
    const factory = vi.fn(() => ws)
    const onError = vi.fn()
    const client = createWsClient({ createWebSocket: factory, onError })
    client.connect()
    ws.onclose?.({ code } as CloseEvent)
    vi.advanceTimersByTime(120_000)
    expect(factory).toHaveBeenCalledOnce()
    expect(client.getState()).toBe('disconnected')
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ status }))
    client.dispose()
  })

  it('connects and delivers valid position and heartbeat messages', () => {
    const sockets: MockWebSocket[] = []
    const states: WsConnectionState[] = []
    const positions: TelemetryReading[] = []
    const heartbeats: string[] = []

    const client = createWsClient({
      url: 'ws://localhost:8080/ws/telemetry',
      createWebSocket: (u) => {
        const ws = new MockWebSocket(u)
        sockets.push(ws)
        return ws
      },
      onConnectionStateChange: (s) => states.push(s),
      onPosition: (r) => positions.push(r),
      onHeartbeat: (t) => heartbeats.push(t),
    })

    client.connect()
    expect(states).toEqual(['connecting'])
    sockets[0].open()
    expect(states).toEqual(['connecting', 'connected'])

    sockets[0].receive({ type: 'position', data: VALID_READING })
    sockets[0].receive({
      type: 'heartbeat',
      server_time: '2026-12-08T04:30:10Z',
    })

    expect(positions).toHaveLength(1)
    expect(positions[0].bus_id).toBe('BUS_012')
    expect(heartbeats).toEqual(['2026-12-08T04:30:10Z'])
  })

  it('drops malformed JSON, invalid telemetry, and unexpected message types safely', () => {
    const sockets: MockWebSocket[] = []
    const invalidReasons: string[] = []

    const client = createWsClient({
      url: 'ws://localhost:8080/ws/telemetry',
      createWebSocket: (u) => {
        const ws = new MockWebSocket(u)
        sockets.push(ws)
        return ws
      },
      onInvalidMessage: (reason) => invalidReasons.push(reason),
    })

    client.connect()
    sockets[0].open()

    sockets[0].receive('{broken-json')
    sockets[0].receive({
      type: 'position',
      data: { ...VALID_READING, latitude: 999 },
    })
    sockets[0].receive({ type: 'unknown_event', foo: 'bar' })

    const diag = client.getDiagnostics()
    expect(diag.invalidJsonCount).toBe(1)
    expect(diag.invalidMessageCount).toBe(2)
    expect(invalidReasons).toEqual([
      'invalid_json',
      'validation_error',
      'validation_error',
    ])
  })

  it('reconnects with exponential backoff capped at 30s and resets after recovery', () => {
    const sockets: MockWebSocket[] = []
    const client = createWsClient({
      url: 'ws://localhost:8080/ws/telemetry',
      createWebSocket: (u) => {
        const ws = new MockWebSocket(u)
        sockets.push(ws)
        return ws
      },
    })

    client.connect()
    expect(sockets).toHaveLength(1)

    const expectedDelays = [1000, 2000, 4000, 8000, 16000, 30000, 30000]
    for (let i = 0; i < expectedDelays.length; i += 1) {
      sockets[sockets.length - 1].drop()
      expect(client.getState()).toBe('reconnecting')
      vi.advanceTimersByTime(expectedDelays[i] - 1)
      expect(sockets).toHaveLength(i + 1)
      vi.advanceTimersByTime(1)
      expect(sockets).toHaveLength(i + 2)
    }

    // Recover -> backoff must reset to 1000 ms on next drop
    sockets[sockets.length - 1].open()
    expect(client.getState()).toBe('connected')

    sockets[sockets.length - 1].drop()
    vi.advanceTimersByTime(999)
    const countBefore = sockets.length
    vi.advanceTimersByTime(1)
    expect(sockets).toHaveLength(countBefore + 1)
  })

  it('does not reconnect after intentional disconnect', () => {
    const sockets: MockWebSocket[] = []
    const client = createWsClient({
      url: 'ws://localhost:8080/ws/telemetry',
      createWebSocket: (u) => {
        const ws = new MockWebSocket(u)
        sockets.push(ws)
        return ws
      },
    })

    client.connect()
    sockets[0].open()
    client.disconnect()

    expect(client.getState()).toBe('disconnected')
    expect(sockets[0].closed).toBe(true)

    vi.advanceTimersByTime(60_000)
    expect(sockets).toHaveLength(1)
  })

  it('reloads snapshot on connect/reconnect and buffers live messages during loading', async () => {
    const sockets: MockWebSocket[] = []
    const events: string[] = []

    let resolveSnapshot: (s: LatestPositionsSnapshot) => void = () => {}
    const getLatestPositions = vi.fn(() => {
      return new Promise<LatestPositionsSnapshot>((resolve) => {
        resolveSnapshot = resolve
      })
    })

    const client = createWsClient({
      url: 'ws://localhost:8080/ws/telemetry',
      restClient: { getLatestPositions },
      createWebSocket: (u) => {
        const ws = new MockWebSocket(u)
        sockets.push(ws)
        return ws
      },
      onSnapshot: (s) => events.push(`snapshot:${s.positions[0].sequence}`),
      onPosition: (r) => events.push(`position:${r.sequence}`),
    })

    client.connect()
    sockets[0].open()
    expect(getLatestPositions).toHaveBeenCalledTimes(1)

    // Messages arriving while snapshot is in flight must be buffered
    sockets[0].receive({
      type: 'position',
      data: { ...VALID_READING, sequence: 1252 },
    })
    sockets[0].receive({
      type: 'position',
      data: { ...VALID_READING, sequence: 1253 },
    })
    expect(events).toEqual([])

    resolveSnapshot(makeSnapshot([{ ...VALID_READING, sequence: 1251 }]))
    await Promise.resolve()
    await Promise.resolve()

    expect(events).toEqual(['snapshot:1251', 'position:1252', 'position:1253'])

    // Drop and reconnect -> triggers fresh snapshot reload
    sockets[0].drop()
    vi.advanceTimersByTime(1000)
    expect(sockets).toHaveLength(2)
    sockets[1].open()
    expect(getLatestPositions).toHaveBeenCalledTimes(2)
  })

  it('handles snapshot buffer overflow with controlled recovery', async () => {
    const sockets: MockWebSocket[] = []
    const getLatestPositions = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<LatestPositionsSnapshot>(() => {}),
      )
      .mockResolvedValueOnce(makeSnapshot([VALID_READING]))

    const client = createWsClient({
      url: 'ws://localhost:8080/ws/telemetry',
      maxBufferSize: 2,
      restClient: { getLatestPositions },
      createWebSocket: (u) => {
        const ws = new MockWebSocket(u)
        sockets.push(ws)
        return ws
      },
    })

    client.connect()
    sockets[0].open()

    // Fill buffer (2) and exceed with 3rd message -> triggers fresh snapshot
    sockets[0].receive({
      type: 'position',
      data: { ...VALID_READING, sequence: 1 },
    })
    sockets[0].receive({
      type: 'position',
      data: { ...VALID_READING, sequence: 2 },
    })
    sockets[0].receive({
      type: 'position',
      data: { ...VALID_READING, sequence: 3 },
    })

    await Promise.resolve()
    await Promise.resolve()

    expect(client.getDiagnostics().bufferedOverflowCount).toBe(1)
    expect(getLatestPositions).toHaveBeenCalledTimes(2)
    expect(client.getState()).toBe('connected')
  })

  it('handles snapshot failure by retrying and cancels snapshot on close', async () => {
    const sockets: MockWebSocket[] = []
    const errors: Error[] = []
    let capturedSignal: AbortSignal | undefined

    const getLatestPositions = vi
      .fn()
      .mockRejectedValueOnce(new Error('Snapshot 503'))
      .mockImplementationOnce((opts?: { signal?: AbortSignal }) => {
        capturedSignal = opts?.signal
        return new Promise<LatestPositionsSnapshot>(() => {})
      })

    const client = createWsClient({
      url: 'ws://localhost:8080/ws/telemetry',
      restClient: { getLatestPositions },
      createWebSocket: (u) => {
        const ws = new MockWebSocket(u)
        sockets.push(ws)
        return ws
      },
      onError: (err) => errors.push(err),
    })

    client.connect()
    sockets[0].open()
    await Promise.resolve()
    await Promise.resolve()

    expect(errors).toHaveLength(1)
    expect(client.getState()).toBe('reconnecting')

    vi.advanceTimersByTime(1000)
    sockets[1].open()
    expect(capturedSignal?.aborted).toBe(false)

    // Closing connection cancels obsolete snapshot request
    sockets[1].drop()
    expect(capturedSignal?.aborted).toBe(true)
  })

  it('prevents duplicate sockets/timers and ignores stale socket callbacks', () => {
    const sockets: MockWebSocket[] = []
    const positions: TelemetryReading[] = []

    const client = createWsClient({
      url: 'ws://localhost:8080/ws/telemetry',
      createWebSocket: (u) => {
        const ws = new MockWebSocket(u)
        sockets.push(ws)
        return ws
      },
      onPosition: (r) => positions.push(r),
    })

    client.connect()
    client.connect()
    expect(sockets).toHaveLength(1)

    const staleSocket = sockets[0]
    client.disconnect()
    client.connect()
    expect(sockets).toHaveLength(2)

    // Stale socket callbacks must not affect active connection
    staleSocket.open()
    staleSocket.receive({ type: 'position', data: VALID_READING })
    expect(positions).toHaveLength(0)
    expect(client.getState()).toBe('connecting')
  })

  it('triggers 30s inactivity warning and clears it on valid telemetry or heartbeat', () => {
    const sockets: MockWebSocket[] = []
    const warnings: boolean[] = []

    const client = createWsClient({
      url: 'ws://localhost:8080/ws/telemetry',
      createWebSocket: (u) => {
        const ws = new MockWebSocket(u)
        sockets.push(ws)
        return ws
      },
      onFeedWarningChange: (stale) => warnings.push(stale),
    })

    client.connect()
    sockets[0].open()

    vi.advanceTimersByTime(29_999)
    expect(client.isFeedStale()).toBe(false)
    vi.advanceTimersByTime(1)
    expect(client.isFeedStale()).toBe(true)
    expect(warnings).toEqual([true])

    // Valid heartbeat clears feed warning and keeps socket connected
    sockets[0].receive({
      type: 'heartbeat',
      server_time: '2026-12-08T04:30:40Z',
    })
    expect(client.isFeedStale()).toBe(false)
    expect(client.getState()).toBe('connected')
    expect(warnings).toEqual([true, false])
  })

  it('cleans up all timers and ignores connect after dispose', () => {
    const sockets: MockWebSocket[] = []
    const warnings: boolean[] = []

    const client = createWsClient({
      url: 'ws://localhost:8080/ws/telemetry',
      createWebSocket: (u) => {
        const ws = new MockWebSocket(u)
        sockets.push(ws)
        return ws
      },
      onFeedWarningChange: (stale) => warnings.push(stale),
    })

    client.connect()
    sockets[0].open()
    client.dispose()

    expect(sockets[0].closed).toBe(true)
    vi.advanceTimersByTime(60_000)
    expect(warnings).toEqual([])

    client.connect()
    expect(sockets).toHaveLength(1)
  })

  it('closes connecting socket cleanly on StrictMode unmount and pagehide', () => {
    const sockets: MockWebSocket[] = []
    const listeners = new Map<string, () => void>()
    vi.stubGlobal('window', {
      addEventListener: (event: string, cb: () => void) => {
        listeners.set(event, cb)
      },
      removeEventListener: (event: string) => {
        listeners.delete(event)
      },
    })

    // Simulate StrictMode mount 1 -> immediate unmount before open
    const client1 = createWsClient({
      url: 'ws://localhost:8080/ws/telemetry',
      createWebSocket: (u) => {
        const ws = new MockWebSocket(u)
        sockets.push(ws)
        return ws
      },
    })
    client1.connect()
    expect(sockets).toHaveLength(1)
    expect(sockets[0].closed).toBe(false)
    client1.dispose()
    expect(sockets[0].closed).toBe(true)
    expect(listeners.has('pagehide')).toBe(false)

    // Simulate StrictMode mount 2 -> open -> pagehide closes cleanly without reconnect
    const client2 = createWsClient({
      url: 'ws://localhost:8080/ws/telemetry',
      createWebSocket: (u) => {
        const ws = new MockWebSocket(u)
        sockets.push(ws)
        return ws
      },
    })
    client2.connect()
    sockets[1].open()
    expect(listeners.has('pagehide')).toBe(true)

    listeners.get('pagehide')?.()
    expect(sockets[1].closed).toBe(true)
    expect(client2.getState()).toBe('disconnected')
    expect(client2.getDiagnostics().reconnectAttempts).toBe(0)

    // bfcache restoration (pageshow with persisted: true) reconnects cleanly
    listeners.get('pageshow')?.({ persisted: true } as unknown as never)
    expect(sockets).toHaveLength(3)
    expect(client2.getState()).toBe('connecting')
    sockets[2].open()
    expect(client2.getState()).toBe('connected')

    client2.dispose()
    vi.unstubAllGlobals()
  })

  it('handles synchronized 120-message burst during snapshot recovery without dropping', async () => {
    const sockets: MockWebSocket[] = []
    const received: TelemetryReading[] = []

    let resolveSnapshot: (s: LatestPositionsSnapshot) => void = () => {}
    const restClient = {
      getLatestPositions: vi.fn(
        () =>
          new Promise<LatestPositionsSnapshot>((resolve) => {
            resolveSnapshot = resolve
          }),
      ),
    }

    const client = createWsClient({
      url: 'ws://localhost:8080/ws/telemetry',
      restClient,
      maxBufferSize: 500,
      createWebSocket: (u) => {
        const ws = new MockWebSocket(u)
        sockets.push(ws)
        return ws
      },
      onPosition: (r) => received.push(r),
    })

    client.connect()
    sockets[0].open()

    for (let i = 1; i <= 120; i += 1) {
      const busId = `BUS_${String(i).padStart(3, '0')}`
      sockets[0].receive({
        type: 'position',
        data: { ...VALID_READING, bus_id: busId, device_id: `DEV_${i}`, sequence: i },
      })
    }

    expect(received).toHaveLength(0)

    resolveSnapshot({
      server_time: '2026-12-08T04:30:05Z',
      serverTimeMs: Date.parse('2026-12-08T04:30:05Z'),
      positions: [],
      rejectedCount: 0,
    })

    await Promise.resolve()
    await Promise.resolve()

    expect(received).toHaveLength(120)
    expect(client.getDiagnostics().bufferedOverflowCount).toBe(0)
    client.dispose()
  })
})
