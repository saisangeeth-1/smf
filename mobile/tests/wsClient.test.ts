import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchLatestPositions } from '../src/services/restClient'
import { MobileWsClient, type MobileWsClientOptions } from '../src/services/wsClient'
import type { LatestPositionsSnapshot } from '../src/types/telemetry'

vi.mock('../src/services/authClient', () => ({
  getStoredToken: async () => 'fixture-token',
}))
vi.mock('../src/services/restClient', async (load) => ({
  ...await load<typeof import('../src/services/restClient')>(),
  fetchLatestPositions: vi.fn(),
}))

class MockSocket {
  static sockets: MockSocket[] = []
  onopen?: () => void
  onclose?: (event: { code: number }) => void

  constructor() {
    MockSocket.sockets.push(this)
  }

  close() {
    this.onclose?.({ code: 1000 })
  }
}

const makeOptions = () => ({
  baseUrl: 'http://127.0.0.1:8000',
  onConnectionStateChange: vi.fn(),
  onFeedWarningChange: vi.fn(),
  onSnapshot: vi.fn(),
  onPosition: vi.fn(),
  onHeartbeat: vi.fn(),
  onError: vi.fn(),
}) satisfies MobileWsClientOptions

function snapshot(time: number): LatestPositionsSnapshot {
  return {
    server_time: new Date(time).toISOString(),
    serverTimeMs: time,
    rejectedCount: 0,
    positions: [],
  }
}

describe('mobile WebSocket recovery', () => {
  beforeEach(() => {
    MockSocket.sockets = []
    vi.useFakeTimers()
    vi.stubGlobal('WebSocket', MockSocket)
    vi.resetAllMocks()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it.each([[4401, 401], [4403, 403]])('terminates retries on close %d', async (code, status) => {
    const opts = makeOptions()
    const client = new MobileWsClient(opts)
    client.start()
    await vi.advanceTimersByTimeAsync(0)
    MockSocket.sockets[0].onclose?.({ code })
    client.reconnectNow()
    await vi.advanceTimersByTimeAsync(90_000)
    expect(MockSocket.sockets).toHaveLength(1)
    expect(opts.onError).toHaveBeenCalledWith(expect.objectContaining({ status }))
    client.stop()
  })

  it('ignores a late REST response from a replaced socket', async () => {
    const opts = makeOptions()
    const client = new MobileWsClient(opts)
    let finishOld: ((result: LatestPositionsSnapshot) => void) | undefined
    vi.mocked(fetchLatestPositions)
      .mockReturnValueOnce(new Promise((resolve) => { finishOld = resolve }))
      .mockResolvedValueOnce(snapshot(20_000))

    client.start()
    await vi.advanceTimersByTimeAsync(0)
    MockSocket.sockets[0].onopen?.()
    client.reconnectNow()
    await vi.advanceTimersByTimeAsync(0)
    MockSocket.sockets[1].onopen?.()
    finishOld?.(snapshot(10_000))
    await vi.advanceTimersByTimeAsync(0)

    expect(opts.onSnapshot).toHaveBeenCalledOnce()
    expect(opts.onSnapshot).toHaveBeenCalledWith(snapshot(20_000))
    client.stop()
  })
})