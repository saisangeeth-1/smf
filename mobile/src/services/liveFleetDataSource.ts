import type {
  ConnectionStatus,
  FleetDataSource,
  ReadingListener,
} from './FleetDataSource'
import { ApiClientError, fetchBuses } from './restClient'
import { MobileWsClient } from './wsClient'

export class LiveFleetDataSource implements FleetDataSource {
  private readonly baseUrl: string
  private readonly wsClient: MobileWsClient
  private readingListeners = new Set<ReadingListener>()
  private connectionListeners = new Set<(s: ConnectionStatus) => void>()
  private feedWarningListeners = new Set<(stale: boolean) => void>()
  private serverTimeListeners = new Set<(offsetMs: number) => void>()
  private busRoutesListeners = new Set<(r: Record<string, string>) => void>()
  private busRegListeners = new Set<(r: Record<string, string>) => void>()
  private errorListeners = new Set<(err: Error) => void>()
  private started = false

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl
    this.wsClient = new MobileWsClient({
      baseUrl,
      onConnectionStateChange: (s) => {
        for (const l of this.connectionListeners) l(s)
      },
      onFeedWarningChange: (stale) => {
        for (const l of this.feedWarningListeners) l(stale)
      },
      onSnapshot: (snap) => {
        const offset = snap.serverTimeMs - Date.now()
        for (const l of this.serverTimeListeners) l(offset)
        for (const r of snap.positions) {
          for (const l of this.readingListeners) l(r)
        }
      },
      onPosition: (reading) => {
        for (const l of this.readingListeners) l(reading)
      },
      onHeartbeat: (serverTimeMs) => {
        const offset = serverTimeMs - Date.now()
        for (const l of this.serverTimeListeners) l(offset)
      },
      onAuthError: () => {
        for (const l of this.errorListeners) l(new ApiClientError('Unauthorized', 401))
      },
    })
  }

  start(): void {
    if (this.started) return
    this.started = true
    void this.loadMetadata()
    this.wsClient.start()
  }

  stop(): void {
    if (!this.started) return
    this.started = false
    this.wsClient.stop()
  }

  reconnect(): void {
    if (this.started) {
      this.wsClient.reconnectNow()
    }
  }

  private async loadMetadata(): Promise<void> {
    try {
      const list = await fetchBuses(this.baseUrl)
      const routes: Record<string, string> = {}
      const regs: Record<string, string> = {}
      for (const b of list) {
        routes[b.bus_id] = b.route_name
        regs[b.bus_id] = b.registration
      }
      for (const l of this.busRoutesListeners) l(routes)
      for (const l of this.busRegListeners) l(regs)
    } catch (err) {
      if (err instanceof Error) {
        for (const l of this.errorListeners) l(err)
      }
    }
  }

  subscribe(listener: ReadingListener): () => void {
    this.readingListeners.add(listener)
    return () => this.readingListeners.delete(listener)
  }

  onConnectionStateChange(listener: (s: ConnectionStatus) => void): () => void {
    this.connectionListeners.add(listener)
    return () => this.connectionListeners.delete(listener)
  }

  onFeedWarningChange(listener: (stale: boolean) => void): () => void {
    this.feedWarningListeners.add(listener)
    return () => this.feedWarningListeners.delete(listener)
  }

  onServerTime(listener: (offsetMs: number) => void): () => void {
    this.serverTimeListeners.add(listener)
    return () => this.serverTimeListeners.delete(listener)
  }

  onBusRoutesChange(listener: (r: Record<string, string>) => void): () => void {
    this.busRoutesListeners.add(listener)
    return () => this.busRoutesListeners.delete(listener)
  }

  onBusRegistrationsChange(listener: (r: Record<string, string>) => void): () => void {
    this.busRegListeners.add(listener)
    return () => this.busRegListeners.delete(listener)
  }

  onError(listener: (err: Error) => void): () => void {
    this.errorListeners.add(listener)
    return () => this.errorListeners.delete(listener)
  }
}
