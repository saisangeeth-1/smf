import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseDataSourceMode } from '../src/services/apiConfig'
import {
  createFleetDataSource,
  DATA_SOURCE_MODE,
} from '../src/services/FleetDataSource'
import { LiveFleetDataSource } from '../src/services/liveFleetDataSource'
import { MockFleetDataSource } from '../src/services/mockFleetDataSource'
import type { WebSocketLike } from '../src/services/wsClient'
import { useFleetStore } from '../src/stores/fleetStore'
import type {
  BusMetadata,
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

const BASE_MS = Date.parse('2026-12-08T05:00:00.000Z')

function makeReading(
  sequence: number,
  overrides: Partial<TelemetryReading> = {},
): TelemetryReading {
  const iso = new Date(BASE_MS + sequence * 5000).toISOString()
  return {
    schema_version: 1,
    bus_id: 'BUS_012',
    device_id: 'DEV_012',
    sequence,
    latitude: 12.8705 + sequence * 0.0001,
    longitude: 80.2257 + sequence * 0.0001,
    speed_kmh: 42.5,
    heading_deg: 135,
    gps_valid: true,
    fix_time: iso,
    received_at: iso,
    ...overrides,
  }
}

function makeSnapshot(
  readings: TelemetryReading[],
  serverTimeIso = '2026-12-08T05:00:10.000Z',
): LatestPositionsSnapshot {
  return {
    server_time: serverTimeIso,
    serverTimeMs: Date.parse(serverTimeIso),
    positions: readings,
    rejectedCount: 0,
  }
}

function wireLiveSourceToStore(source: LiveFleetDataSource): () => void {
  const store = useFleetStore.getState()
  const unsub1 = source.onConnectionStateChange((s) =>
    store.setConnectionStatus(s),
  )
  const unsub2 = source.onFeedWarningChange((stale) =>
    store.setFeedStale(stale),
  )
  const unsub3 = source.onServerTime((offset) =>
    store.setServerOffsetMs(offset),
  )
  const unsub4 = source.onBusRoutesChange((routes) =>
    store.setBusRoutes(routes),
  )
  const unsubReg = source.onBusRegistrationsChange((regs) =>
    store.setBusRegistrations(regs),
  )
  const unsub5 = source.subscribe((reading) => store.ingestReading(reading))
  return () => {
    unsub1()
    unsub2()
    unsub3()
    unsub4()
    unsubReg()
    unsub5()
  }
}

describe('data source configuration', () => {
  it('defaults to mock when VITE_DATA_SOURCE is unset and rejects invalid values', () => {
    expect(DATA_SOURCE_MODE).toBe('mock')
    expect(parseDataSourceMode(undefined)).toBe('mock')
    expect(parseDataSourceMode('')).toBe('mock')
    expect(parseDataSourceMode('MOCK')).toBe('mock')
    expect(parseDataSourceMode('live')).toBe('live')
    expect(() => parseDataSourceMode('staging')).toThrow(
      /Invalid VITE_DATA_SOURCE/,
    )
  })

  it('selects MockFleetDataSource or LiveFleetDataSource via mode config', () => {
    expect(createFleetDataSource('mock')).toBeInstanceOf(MockFleetDataSource)
    expect(createFleetDataSource('live')).toBeInstanceOf(LiveFleetDataSource)
  })
})

describe('LiveFleetDataSource', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    useFleetStore.getState().clear()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('loads REST positions when the WebSocket never opens', async () => {
    const rest = {
      getBuses: vi.fn().mockResolvedValue([]),
      getLatestPositions: vi.fn().mockResolvedValue({
        serverTimeMs: Date.now(),
        positions: [{ bus_id: 'BUS_121' }],
      }),
    }
    const readings: unknown[] = []
    const source = new LiveFleetDataSource({
      restClient: rest,
      wsClient: {
        connect: vi.fn(),
        disconnect: vi.fn(),
        dispose: vi.fn(),
        getState: () => 'connecting',
        isFeedStale: () => false,
        getDiagnostics: () => ({ invalidJsonCount: 0, invalidMessageCount: 0, bufferedOverflowCount: 0, reconnectAttempts: 0 }),
      },
    })
    source.subscribe((reading) => readings.push(reading))
    source.start()
    await vi.advanceTimersByTimeAsync(351)
    expect(rest.getLatestPositions).toHaveBeenCalledOnce()
    expect(readings).toEqual([{ bus_id: 'BUS_121' }])
    source.stop()
  })

  it('loads bus metadata, initial snapshot, server clock offset, and live telemetry', async () => {
    const sockets: MockWebSocket[] = []
    const metadata: BusMetadata[] = [
      {
        bus_id: 'BUS_012',
        registration: 'TN-00-XX-0012',
        route_name: 'Route 12',
        device_id: 'DEV_012',
      },
    ]

    const restClient = {
      getBuses: vi.fn().mockResolvedValue(metadata),
      getLatestPositions: vi
        .fn()
        .mockResolvedValue(
          makeSnapshot([makeReading(1)], '2026-12-08T05:00:30.000Z'),
        ),
    }

    const localNow = Date.parse('2026-12-08T05:00:00.000Z')
    const source = new LiveFleetDataSource({
      restClient,
      createWebSocket: (u) => {
        const ws = new MockWebSocket(u)
        sockets.push(ws)
        return ws
      },
      nowMs: () => localNow,
    })

    const unwire = wireLiveSourceToStore(source)
    source.start()

    await Promise.resolve()
    await Promise.resolve()
    expect(useFleetStore.getState().busRoutes['BUS_012']).toBe('Route 12')
    expect(useFleetStore.getState().busRegistrations['BUS_012']).toBe(
      'TN-00-XX-0012',
    )
    expect(useFleetStore.getState().busRegistrations['BUS_999']).toBeUndefined()

    sockets[0].open()
    await Promise.resolve()
    await Promise.resolve()

    expect(useFleetStore.getState().connectionStatus).toBe('connected')
    expect(useFleetStore.getState().serverOffsetMs).toBe(30_000)
    expect(useFleetStore.getState().buses['BUS_012'].sequence).toBe(1)
    expect(source.getRoutes()).toEqual([])

    // Live telemetry + duplicate + unknown bus
    sockets[0].receive({ type: 'position', data: makeReading(2) })
    sockets[0].receive({ type: 'position', data: makeReading(2) })
    sockets[0].receive({
      type: 'position',
      data: makeReading(1, { bus_id: 'BUS_999', device_id: 'DEV_999' }),
    })

    const state = useFleetStore.getState()
    expect(state.buses['BUS_012'].sequence).toBe(2)
    expect(state.counters.duplicate).toBe(1)
    expect(state.trails['BUS_012']).toHaveLength(2)
    expect(state.buses['BUS_999']).toBeDefined()
    expect(state.busRoutes['BUS_999'] ?? 'Unregistered').toBe('Unregistered')

    unwire()
    source.stop()
    expect(sockets[0].closed).toBe(true)
  })

  it('prevents snapshot recovery from regressing newer telemetry and preserves state on reconnect', async () => {
    const sockets: MockWebSocket[] = []
    const restClient = {
      getBuses: vi.fn().mockResolvedValue([]),
      getLatestPositions: vi
        .fn()
        .mockResolvedValueOnce(makeSnapshot([makeReading(10)]))
        .mockResolvedValueOnce(makeSnapshot([makeReading(8)])),
    }

    const source = new LiveFleetDataSource({
      restClient,
      createWebSocket: (u) => {
        const ws = new MockWebSocket(u)
        sockets.push(ws)
        return ws
      },
    })

    const unwire = wireLiveSourceToStore(source)
    source.start()

    sockets[0].open()
    await Promise.resolve()
    await Promise.resolve()

    // Newer live reading seq 12 arrives
    sockets[0].receive({ type: 'position', data: makeReading(12) })
    expect(useFleetStore.getState().buses['BUS_012'].sequence).toBe(12)

    // Network drop: fleet state must remain preserved during reconnecting
    sockets[0].drop()
    expect(useFleetStore.getState().connectionStatus).toBe('reconnecting')
    expect(useFleetStore.getState().buses['BUS_012'].sequence).toBe(12)

    // Reconnect with older snapshot seq 8 -> must not overwrite seq 12
    vi.advanceTimersByTime(1000)
    sockets[1].open()
    await Promise.resolve()
    await Promise.resolve()

    expect(useFleetStore.getState().buses['BUS_012'].sequence).toBe(12)
    expect(useFleetStore.getState().counters.outOfOrder).toBe(1)

    // Feed inactivity warning propagates cleanly
    vi.advanceTimersByTime(30_000)
    expect(useFleetStore.getState().feedStale).toBe(true)

    unwire()
    source.stop()
  })

  it('continues live tracking when metadata fails and does not prune telemetry when metadata arrives late', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const sockets: MockWebSocket[] = []

    let resolveLateMetadata: (buses: BusMetadata[]) => void = () => {}
    const restClient = {
      getBuses: vi
        .fn()
        .mockRejectedValueOnce(new Error('Metadata 500'))
        .mockImplementationOnce(
          () =>
            new Promise<BusMetadata[]>((resolve) => {
              resolveLateMetadata = resolve
            }),
        ),
      getLatestPositions: vi
        .fn()
        .mockResolvedValue(makeSnapshot([makeReading(1)])),
    }

    const errors: Error[] = []
    const source = new LiveFleetDataSource({
      restClient,
      createWebSocket: (u) => {
        const ws = new MockWebSocket(u)
        sockets.push(ws)
        return ws
      },
    })

    const unwire = wireLiveSourceToStore(source)
    const unsubErr = source.onError((e) => errors.push(e))

    source.start()
    await Promise.resolve()
    await Promise.resolve()
    expect(errors).toHaveLength(1)
    expect(warnSpy).toHaveBeenCalled()

    // Live tracking still works despite failed metadata
    sockets[0].open()
    await Promise.resolve()
    await Promise.resolve()
    expect(useFleetStore.getState().buses['BUS_012']).toBeDefined()

    unsubErr()
    unwire()
    source.stop()

    // Second run: telemetry arrives BEFORE late metadata (which omits BUS_012)
    useFleetStore.getState().clear()
    const sockets2: MockWebSocket[] = []
    const source2 = new LiveFleetDataSource({
      restClient,
      createWebSocket: (u) => {
        const ws = new MockWebSocket(u)
        sockets2.push(ws)
        return ws
      },
    })
    const unwire2 = wireLiveSourceToStore(source2)
    source2.start()

    sockets2[0].open()
    await Promise.resolve()
    await Promise.resolve()
    expect(useFleetStore.getState().buses['BUS_012']).toBeDefined()

    // Late metadata arrives only for BUS_099 -> must NOT remove BUS_012 telemetry
    resolveLateMetadata([
      {
        bus_id: 'BUS_099',
        registration: 'TN-00-XX-0099',
        route_name: 'Route 99',
        device_id: 'DEV_099',
      },
    ])
    await Promise.resolve()
    await Promise.resolve()

    expect(useFleetStore.getState().buses['BUS_012']).toBeDefined()
    expect(useFleetStore.getState().busRoutes['BUS_099']).toBe('Route 99')

    unwire2()
    source2.stop()
  })
})
