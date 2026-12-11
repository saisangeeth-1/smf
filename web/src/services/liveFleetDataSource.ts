import type { LineString } from 'geojson'
import type { BusMetadata } from '../types/telemetry'
import {
  buildWebSocketUrl,
  DEFAULT_DATA_SOURCE_MODE,
  parseDataSourceMode,
  type DataSourceMode,
} from './apiConfig'
import { createRestClient, type FleetRestClient } from './restClient'
import {
  createWsClient,
  type FleetWsClient,
  type WebSocketLike,
  type WsConnectionState,
} from './wsClient'

export interface LiveFleetDataSourceOptions {
  restClient?: Pick<FleetRestClient, 'getBuses' | 'getLatestPositions'>
  wsClient?: FleetWsClient
  createWebSocket?: (url: string) => WebSocketLike
  nowMs?: () => number
}

/**
 * Live implementation of `FleetDataSource` composing the REST client (for bus
 * metadata and snapshot recovery) and WebSocket client (for live telemetry,
 * reconnection, and 30s feed inactivity warnings).
 */
export class LiveFleetDataSource {
  private readonly restClient: Pick<
    FleetRestClient,
    'getBuses' | 'getLatestPositions'
  >
  private readonly wsClient: FleetWsClient
  private readonly nowMs: () => number

  private readingListeners = new Set<(reading: unknown) => void>()
  private connectionListeners = new Set<(status: WsConnectionState) => void>()
  private feedWarningListeners = new Set<(stale: boolean) => void>()
  private serverTimeListeners = new Set<(serverOffsetMs: number) => void>()
  private busRoutesListeners = new Set<
    (busRoutes: Record<string, string>) => void
  >()
  private busRegistrationsListeners = new Set<
    (busRegistrations: Record<string, string>) => void
  >()
  private errorListeners = new Set<(error: Error) => void>()

  private started = false
  private metadataAbortController: AbortController | null = null
  private bootstrap: AbortController | null = null
  private bootstrapTimer: ReturnType<typeof setTimeout> | null = null
  private nextMetadataRefresh = 0
  private currentConnectionState: WsConnectionState = 'disconnected'
  private currentFeedStale = false
  private busRoutes: Record<string, string> = {}
  private busRegistrations: Record<string, string> = {}

  constructor(options: LiveFleetDataSourceOptions = {}) {
    this.restClient = options.restClient ?? createRestClient()
    this.nowMs = options.nowMs ?? (() => Date.now())

    this.wsClient =
      options.wsClient ??
      createWsClient({
        url: buildWebSocketUrl(),
        restClient: this.restClient,
        createWebSocket: options.createWebSocket,
        onConnectionStateChange: (next) => this.handleConnectionState(next),
        onFeedWarningChange: (stale) => this.handleFeedWarning(stale),
        onSnapshot: (snapshot) => {
          this.cancelBootstrap()
          this.handleSnapshot(snapshot)
          this.refreshMetadata()
        },
        onPosition: (reading) => {
          this.emitReading(reading)
        },
        onHeartbeat: (_serverTime, serverTimeMs) => {
          this.emitServerTime(serverTimeMs)
          this.refreshMetadata()
        },
        onError: (err) => {
          this.emitError(err)
        },
      })
  }

  start(): void {
    if (this.started) {
      return
    }
    this.started = true
    this.nextMetadataRefresh = 0
    this.refreshMetadata()
    this.bootstrapTimer = setTimeout(() => {
      this.bootstrapTimer = null
      const controller = new AbortController()
      this.bootstrap = controller
      void this.restClient.getLatestPositions({ signal: controller.signal }).then((snapshot) => {
        if (this.started && !controller.signal.aborted) this.handleSnapshot(snapshot)
      }).catch((err: unknown) => {
        if (!controller.signal.aborted && err instanceof Error) this.emitError(err)
      })
    }, 350)
    this.wsClient.connect()
  }

  stop(): void {
    if (!this.started) {
      return
    }
    this.started = false
    this.cancelBootstrap()

    if (this.metadataAbortController) {
      this.metadataAbortController.abort()
      this.metadataAbortController = null
    }

    this.wsClient.disconnect()
  }

  subscribe(listener: (reading: unknown) => void): () => void {
    this.readingListeners.add(listener)
    return () => {
      this.readingListeners.delete(listener)
    }
  }

  onConnectionStateChange(
    listener: (status: WsConnectionState) => void,
  ): () => void {
    this.connectionListeners.add(listener)
    listener(this.currentConnectionState)
    return () => {
      this.connectionListeners.delete(listener)
    }
  }

  onFeedWarningChange(listener: (stale: boolean) => void): () => void {
    this.feedWarningListeners.add(listener)
    listener(this.currentFeedStale)
    return () => {
      this.feedWarningListeners.delete(listener)
    }
  }

  onServerTime(listener: (serverOffsetMs: number) => void): () => void {
    this.serverTimeListeners.add(listener)
    return () => {
      this.serverTimeListeners.delete(listener)
    }
  }

  onBusRoutesChange(
    listener: (busRoutes: Record<string, string>) => void,
  ): () => void {
    this.busRoutesListeners.add(listener)
    return () => {
      this.busRoutesListeners.delete(listener)
    }
  }

  onBusRegistrationsChange(
    listener: (busRegistrations: Record<string, string>) => void,
  ): () => void {
    this.busRegistrationsListeners.add(listener)
    return () => {
      this.busRegistrationsListeners.delete(listener)
    }
  }

  onError(listener: (error: Error) => void): () => void {
    this.errorListeners.add(listener)
    return () => {
      this.errorListeners.delete(listener)
    }
  }

  getBusRoutes(): Record<string, string> {
    return { ...this.busRoutes }
  }

  getBusRegistrations(): Record<string, string> {
    return { ...this.busRegistrations }
  }

  /**
   * Real route geometry is outside MVP scope (API-CONTRACT.md section 3).
   */
  getRoutes(): Array<{
    id: string
    name: string
    colour?: string
    geometry: LineString
  }> {
    return []
  }

  private cancelBootstrap(): void {
    if (this.bootstrapTimer) clearTimeout(this.bootstrapTimer)
    this.bootstrapTimer = null
    this.bootstrap?.abort()
    this.bootstrap = null
  }

  private handleSnapshot(snapshot: Awaited<ReturnType<FleetRestClient['getLatestPositions']>>): void {
    this.emitServerTime(snapshot.serverTimeMs)
    for (const reading of snapshot.positions) this.emitReading(reading)
  }

  private refreshMetadata(): void {
    if (!this.started || this.nowMs() < this.nextMetadataRefresh) return
    this.nextMetadataRefresh = this.nowMs() + 30_000
    void this.loadBusMetadata()
  }

  private async loadBusMetadata(): Promise<void> {
    if (this.metadataAbortController) {
      this.metadataAbortController.abort()
    }
    const controller = new AbortController()
    this.metadataAbortController = controller

    try {
      const buses: BusMetadata[] = await this.restClient.getBuses({
        signal: controller.signal,
      })

      if (!this.started || controller.signal.aborted) {
        return
      }

      const mappedRoutes: Record<string, string> = {}
      const mappedRegistrations: Record<string, string> = {}
      for (const bus of buses) {
        mappedRoutes[bus.bus_id] = bus.route_name
        const reg = bus.registration.trim()
        if (reg.length > 0) {
          mappedRegistrations[bus.bus_id] = reg
        }
      }
      this.busRoutes = mappedRoutes
      this.busRegistrations = mappedRegistrations

      for (const listener of this.busRoutesListeners) {
        listener(this.getBusRoutes())
      }
      for (const listener of this.busRegistrationsListeners) {
        listener(this.getBusRegistrations())
      }
    } catch (error) {
      if (controller.signal.aborted || !this.started) {
        return
      }
      const err =
        error instanceof Error
          ? error
          : new Error('Failed to load bus metadata')
      console.warn('LiveFleetDataSource metadata fetch failed:', err.message)
      this.emitError(err)
    } finally {
      if (this.metadataAbortController === controller) {
        this.metadataAbortController = null
      }
    }
  }

  private handleConnectionState(next: WsConnectionState): void {
    this.currentConnectionState = next
    for (const listener of this.connectionListeners) {
      listener(next)
    }
  }

  private handleFeedWarning(stale: boolean): void {
    this.currentFeedStale = stale
    for (const listener of this.feedWarningListeners) {
      listener(stale)
    }
  }

  private emitServerTime(serverTimeMs: number): void {
    if (!Number.isFinite(serverTimeMs)) {
      return
    }
    const offsetMs = serverTimeMs - this.nowMs()
    for (const listener of this.serverTimeListeners) {
      listener(offsetMs)
    }
  }

  private emitReading(reading: unknown): void {
    for (const listener of this.readingListeners) {
      listener(reading)
    }
  }

  private emitError(error: Error): void {
    for (const listener of this.errorListeners) {
      listener(error)
    }
  }
}

export { DEFAULT_DATA_SOURCE_MODE, parseDataSourceMode, type DataSourceMode }
