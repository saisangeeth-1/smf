import {
  wsMessageSchema,
  type LatestPositionsSnapshot,
  type TelemetryReading,
} from '../types/telemetry'
import { getStoredToken } from './authClient'
import type { ConnectionStatus } from './FleetDataSource'
import { ApiClientError, fetchLatestPositions } from './restClient'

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
  onError: (error: ApiClientError) => void
}

export class MobileWsClient {
  private ws: WebSocket | null = null
  private stopped = true
  private epoch = 0
  private retryAttempt = 0
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private feedTimer: ReturnType<typeof setInterval> | null = null
  private lastMessageAt = 0
  private recovery: AbortController | null = null
  private denied = false

  constructor(private readonly opts: MobileWsClientOptions) {}

  start(): void {
    if (!this.stopped) return
    this.stopped = false
    this.lastMessageAt = Date.now()
    this.feedTimer = setInterval(() => {
      this.opts.onFeedWarningChange(Date.now() - this.lastMessageAt > 30_000)
    }, 5000)
    this.reconnectNow()
  }

  stop(): void {
    this.stopped = true
    this.resetConnection()
    if (this.feedTimer) clearInterval(this.feedTimer)
    this.feedTimer = null
    this.opts.onConnectionStateChange('disconnected')
  }

  reconnectNow(): void {
    if (this.stopped || this.denied) return
    this.resetConnection()
    this.retryAttempt = 0
    void this.connect(this.epoch)
  }

  private resetConnection(): void {
    this.epoch += 1
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
    this.recovery?.abort()
    this.recovery = null
    const ws = this.ws
    this.ws = null
    if (ws) ws.close()
  }

  private rejectAccess(status: number): void {
    this.denied = true
    this.stop()
    this.opts.onFeedWarningChange(true)
    this.opts.onError(new ApiClientError('WebSocket access rejected', status))
  }

  private scheduleReconnect(epoch: number): void {
    if (this.stopped || this.epoch !== epoch) return
    if (this.retryAttempt >= 6) {
      this.opts.onConnectionStateChange('disconnected')
      this.opts.onFeedWarningChange(true)
      return
    }
    this.opts.onConnectionStateChange('reconnecting')
    const delay = Math.min(30_000, 1000 * 2 ** this.retryAttempt++)
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      void this.connect(epoch)
    }, delay)
  }

  private async connect(epoch: number): Promise<void> {
    if (this.stopped || this.epoch !== epoch) return
    this.opts.onConnectionStateChange(this.retryAttempt ? 'reconnecting' : 'connecting')

    const token = await getStoredToken(this.opts.baseUrl)
    if (this.stopped || this.epoch !== epoch) return
    if (!token) {
      this.rejectAccess(401)
      return
    }
    type RnWsCtor = new (
      url: string,
      protocols: undefined,
      options: { headers: Record<string, string> },
    ) => WebSocket

    const WsCtor = WebSocket as unknown as RnWsCtor
    let ws: WebSocket
    try {
      ws = new WsCtor(buildWsUrl(this.opts.baseUrl), undefined, {
        headers: { Authorization: 'Bearer ' + token },
      })
    } catch {
      this.scheduleReconnect(epoch)
      return
    }
    this.ws = ws
    let handshakeStatus: number | undefined
    let opened = false
    let buffering = true
    const pending: TelemetryReading[] = []

    ws.onopen = async () => {
      if (this.ws !== ws) return
      opened = true
      const controller = new AbortController()
      this.recovery = controller
      try {
        const snapshot = await fetchLatestPositions(this.opts.baseUrl, controller.signal)
        if (this.ws !== ws || controller.signal.aborted) return
        this.opts.onSnapshot(snapshot)
        for (const reading of pending) this.opts.onPosition(reading)
        pending.length = 0
        buffering = false
        this.retryAttempt = 0
        this.lastMessageAt = Date.now()
        this.opts.onFeedWarningChange(false)
        this.opts.onConnectionStateChange('connected')
      } catch (error) {
        if (this.ws !== ws || controller.signal.aborted) return
        if (error instanceof ApiClientError && (error.status === 401 || error.status === 403)) {
          this.rejectAccess(error.status)
        } else {
          ws.close()
        }
      } finally {
        if (this.recovery === controller) this.recovery = null
      }
    }

    ws.onmessage = (event) => {
      if (this.ws !== ws) return
      try {
        const parsed = wsMessageSchema.safeParse(JSON.parse(String(event.data)))
        if (!parsed.success) return
        this.lastMessageAt = Date.now()
        this.opts.onFeedWarningChange(false)
        if (parsed.data.type === 'heartbeat') {
          this.opts.onHeartbeat(Date.parse(parsed.data.server_time))
        } else if (!buffering) {
          this.opts.onPosition(parsed.data.data)
        } else if (pending.length >= 500) {
          ws.close()
        } else {
          pending.push(parsed.data.data)
        }
      } catch {
        // Drop malformed frames without affecting recovery.
      }
    }

    ws.onerror = (event) => {
      const message = (event as { message?: string }).message ?? ''
      const status = /(?:response|HTTP)[^0-9]*(401|403)\b/i.exec(message)?.[1]
      if (status) handshakeStatus = Number(status)
    }

    ws.onclose = async (event) => {
      if (this.ws !== ws) return
      this.ws = null
      this.recovery?.abort()
      this.recovery = null
      if (event.code === 4401 || event.code === 4403 || handshakeStatus === 401) {
        this.rejectAccess(event.code === 4403 ? 403 : 401)
        return
      }
      // A pre-upgrade HTTP 403 can also mean the bearer token expired.
      if (!opened) {
        const controller = new AbortController()
        this.recovery = controller
        try {
          await fetchLatestPositions(this.opts.baseUrl, controller.signal)
        } catch (error) {
          if (this.epoch !== epoch) return
          if (error instanceof ApiClientError && (error.status === 401 || error.status === 403)) {
            this.rejectAccess(error.status)
            return
          }
        } finally {
          if (this.recovery === controller) this.recovery = null
        }
        if (this.epoch !== epoch) return
        if (handshakeStatus === 403) {
          this.rejectAccess(403)
          return
        }
      }
      this.scheduleReconnect(epoch)
    }
  }
}
