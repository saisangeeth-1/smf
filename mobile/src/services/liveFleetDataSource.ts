import type {
  ConnectionStatus,
  FleetDataSource,
  ReadingListener,
} from './FleetDataSource'
import { fetchBuses, fetchLatestPositions } from './restClient'
import type { LatestPositionsSnapshot } from '../types/telemetry'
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
  private bootstrap: AbortController | null = null
  private bootstrapTimer: ReturnType<typeof setTimeout> | null = null
  private metadata: AbortController | null = null
  private nextMetadataRefresh = 0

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
        this.cancelBootstrap()
        this.emitSnapshot(snap)
        this.refreshMetadata()
      },
      onPosition: (reading) => {
        for (const l of this.readingListeners) l(reading)
      },
      onHeartbeat: (serverTimeMs) => {
        const offset = serverTimeMs - Date.now()
        for (const l of this.serverTimeListeners) l(offset)
        this.refreshMetadata()
      },
      onError: (error) => {
        for (const l of this.errorListeners) l(error)
      },
    })
  }

  start(): void {
    if (this.started) return
    this.started = true
    this.refreshMetadata()
    this.bootstrapTimer = setTimeout(() => {
      this.bootstrapTimer = null
      const controller = new AbortController()
      this.bootstrap = controller
      void fetchLatestPositions(this.baseUrl, controller.signal).then((snapshot) => {
        if (!controller.signal.aborted) this.emitSnapshot(snapshot)
      }).catch((err: unknown) => {
        if (!controller.signal.aborted && err instanceof Error) {
          for (const listener of this.errorListeners) listener(err)
        }
      })
    }, 350)
    this.wsClient.start()
  }

  stop(): void {
    if (!this.started) return
    this.started = false
    this.cancelBootstrap()
    this.metadata?.abort()
    this.metadata = null
    this.wsClient.stop()
  }

  reconnect(): void {
    if (this.started) {
      this.wsClient.reconnectNow()
    }
  }

  private cancelBootstrap(): void {
    if (this.bootstrapTimer) clearTimeout(this.bootstrapTimer)
    this.bootstrapTimer = null
    this.bootstrap?.abort()
    this.bootstrap = null
  }

  private emitSnapshot(snapshot: LatestPositionsSnapshot): void {
    for (const listener of this.serverTimeListeners) listener(snapshot.serverTimeMs - Date.now())
    for (const reading of snapshot.positions) {
      for (const listener of this.readingListeners) listener(reading)
    }
  }

  private refreshMetadata(): void {
    if (!this.started || Date.now() < this.nextMetadataRefresh) return
    this.nextMetadataRefresh = Date.now() + 30_000
    void this.loadMetadata()
  }

  private async loadMetadata(): Promise<void> {
    this.metadata?.abort()
    const controller = new AbortController()
    this.metadata = controller
    try {
      const list = await fetchBuses(this.baseUrl, controller.signal)
      if (controller.signal.aborted) return
      const routes: Record<string, string> = {}
      const regs: Record<string, string> = {}
      for (const b of list) {
        routes[b.bus_id] = b.route_name
        regs[b.bus_id] = b.registration
      }
      for (const l of this.busRoutesListeners) l(routes)
      for (const l of this.busRegListeners) l(regs)
    } catch (err) {
      if (!controller.signal.aborted && err instanceof Error) {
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
