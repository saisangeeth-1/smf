import {
  wsMessageSchema,
  type LatestPositionsSnapshot,
  type TelemetryReading,
} from '../types/telemetry'
import { getStoredToken } from './authClient'
import type { ConnectionStatus } from './FleetDataSource'
import { fetchLatestPositions } from './restClient'

export function buildWsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '')
  if (trimmed.startsWith('https://')) {
    return `wss://${trimmed.slice('https://'.length)}/ws/telemetry`
  }
  if (trimmed.startsWith('http://')) {
    return `ws://${trimmed.slice('http://'.length)}/ws/telemetry`
  }
  return `${trimmed}/ws/telemetry`
}

export interface MobileWsClientOptions {
  baseUrl: string
  onConnectionStateChange: (status: ConnectionStatus) => void
  onFeedWarningChange: (stale: boolean) => void
  onSnapshot: (snapshot: LatestPositionsSnapshot) => void
  onPosition: (reading: TelemetryReading) => void
  onHeartbeat: (serverTimeMs: number) => void
  onAuthError: () => void
}

export class MobileWsClient {
  private readonly opts: MobileWsClientOptions
  private ws: WebSocket | null = null
  private stopped = true
  private retryAttempt = 0
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private feedTimer: ReturnType<typeof setInterval> | null = null
  private lastMessageAt = 0
  private snapshotInFlight = false
  private bufferedMessages: TelemetryReading[] = []

  constructor(opts: MobileWsClientOptions) {
    this.opts = opts
  }

  start(): void {
    if (!this.stopped) return
    this.stopped = false
    this.retryAttempt = 0
    this.lastMessageAt = Date.now()
    this.feedTimer = setInterval(() => {
      const stale = Date.now() - this.lastMessageAt > 30_000
      this.opts.onFeedWarningChange(stale)
    }, 5000)
    void this.openAndRecover()
  }

  stop(): void {
    this.stopped = true
    if (this.retryTimer) {
      clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
    if (this.feedTimer) {
      clearInterval(this.feedTimer)
      this.feedTimer = null
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client stop')
      } catch {
        // ignore
      }
      this.ws = null
    }
    this.opts.onConnectionStateChange('disconnected')
  }

  reconnectNow(): void {
    if (this.stopped) return
    if (this.ws) {
      try {
        this.ws.close(1000, 'Foreground refresh')
      } catch {
        // ignore
      }
      this.ws = null
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
    this.retryAttempt = 0
    void this.openAndRecover()
  }

  private async openAndRecover(): Promise<void> {
    if (this.stopped) return
    this.opts.onConnectionStateChange(
      this.retryAttempt > 0 ? 'reconnecting' : 'connecting',
    )

    const token = await getStoredToken()
    const wsUrl = buildWsUrl(this.opts.baseUrl)
    type RnWsCtor = new (
      url: string,
      protocols?: string | string[],
      options?: { headers?: Record<string, string> },
    ) => WebSocket

    const WsCtor = WebSocket as unknown as RnWsCtor
    const ws = new WsCtor(
      wsUrl,
      undefined,
      token ? { headers: { Authorization: `Bearer ${token}` } } : undefined,
    )
    this.ws = ws

    ws.onopen = async () => {
      if (this.stopped || this.ws !== ws) return
      this.retryAttempt = 0
      this.lastMessageAt = Date.now()
      this.opts.onFeedWarningChange(false)
      this.snapshotInFlight = true
      this.bufferedMessages = []

      try {
        const snapshot = await fetchLatestPositions(this.opts.baseUrl)
        if (this.stopped || this.ws !== ws) return
        this.opts.onSnapshot(snapshot)
        for (const buffered of this.bufferedMessages) {
          this.opts.onPosition(buffered)
        }
        this.bufferedMessages = []
        this.snapshotInFlight = false
        this.opts.onConnectionStateChange('connected')
      } catch (err) {
        this.snapshotInFlight = false
        if (err && typeof err === 'object' && 'status' in err && err.status === 401) {
          this.opts.onAuthError()
          this.stop()
          return
        }
        ws.close()
      }
    }

    ws.onmessage = (event) => {
      if (this.stopped || this.ws !== ws) return
      this.lastMessageAt = Date.now()
      this.opts.onFeedWarningChange(false)
      try {
        const json: unknown = JSON.parse(String(event.data))
        const parsed = wsMessageSchema.safeParse(json)
        if (!parsed.success) return
        if (parsed.data.type === 'heartbeat') {
          this.opts.onHeartbeat(Date.parse(parsed.data.server_time))
        } else if (this.snapshotInFlight) {
          this.bufferedMessages.push(parsed.data.data)
          if (this.bufferedMessages.length > 500) {
            this.bufferedMessages.shift()
          }
        } else {
          this.opts.onPosition(parsed.data.data)
        }
      } catch {
        // drop invalid JSON
      }
    }

    ws.onclose = (event) => {
      if (this.ws !== ws) return
      this.ws = null
      if (this.stopped) return
      if (event.code === 4401) {
        this.opts.onAuthError()
        this.stop()
        return
      }
      this.opts.onConnectionStateChange('reconnecting')
      const delayMs = Math.min(30_000, 1000 * 2 ** this.retryAttempt)
      this.retryAttempt += 1
      this.retryTimer = setTimeout(() => {
        void this.openAndRecover()
      }, delayMs)
    }
  }
}
