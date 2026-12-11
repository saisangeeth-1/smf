import {
  wsMessageSchema,
  type LatestPositionsSnapshot,
  type TelemetryReading,
} from '../types/telemetry'
import { buildWebSocketUrl } from './apiConfig'
import { ApiClientError, type FleetRestClient } from './restClient'

export type WsConnectionState =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'

export const RECONNECT_BACKOFF_MS: readonly number[] = [
  1000,
  2000,
  4000,
  8000,
  16000,
  30000,
]

export const DEFAULT_INACTIVITY_TIMEOUT_MS = 30_000
export const DEFAULT_MAX_BUFFER_SIZE = 500

export interface WebSocketLike {
  readyState: number
  onopen: ((ev: Event) => unknown) | null
  onmessage: ((ev: MessageEvent) => unknown) | null
  onerror: ((ev: Event) => unknown) | null
  onclose: ((ev: CloseEvent) => unknown) | null
  close(code?: number, reason?: string): void
}

export interface WsDiagnostics {
  invalidJsonCount: number
  invalidMessageCount: number
  bufferedOverflowCount: number
  reconnectAttempts: number
}

export interface WsClientCallbacks {
  onConnectionStateChange?: (state: WsConnectionState) => void
  onSnapshot?: (snapshot: LatestPositionsSnapshot) => void
  onPosition?: (reading: TelemetryReading) => void
  onHeartbeat?: (serverTime: string, serverTimeMs: number) => void
  onFeedWarningChange?: (stale: boolean) => void
  onError?: (error: Error) => void
  onInvalidMessage?: (
    reason: 'invalid_json' | 'validation_error',
    details: unknown,
  ) => void
}

export interface WsClientOptions extends WsClientCallbacks {
  url?: string
  restClient?: Pick<FleetRestClient, 'getLatestPositions'>
  createWebSocket?: (url: string) => WebSocketLike
  maxBufferSize?: number
  inactivityTimeoutMs?: number
  reconnectDelaysMs?: readonly number[]
}

export interface FleetWsClient {
  connect(): void
  disconnect(): void
  dispose(): void
  getState(): WsConnectionState
  isFeedStale(): boolean
  getDiagnostics(): WsDiagnostics
}

export function createWsClient(options: WsClientOptions = {}): FleetWsClient {
  const url = options.url ?? buildWebSocketUrl()
  const restClient = options.restClient
  const createWebSocket =
    options.createWebSocket ?? ((targetUrl: string) => new WebSocket(targetUrl))
  const maxBufferSize = options.maxBufferSize ?? DEFAULT_MAX_BUFFER_SIZE
  const inactivityTimeoutMs =
    options.inactivityTimeoutMs ?? DEFAULT_INACTIVITY_TIMEOUT_MS
  const reconnectDelaysMs = options.reconnectDelaysMs ?? RECONNECT_BACKOFF_MS

  let callbacks: WsClientCallbacks = {
    onConnectionStateChange: options.onConnectionStateChange,
    onSnapshot: options.onSnapshot,
    onPosition: options.onPosition,
    onHeartbeat: options.onHeartbeat,
    onFeedWarningChange: options.onFeedWarningChange,
    onError: options.onError,
    onInvalidMessage: options.onInvalidMessage,
  }

  let state: WsConnectionState = 'disconnected'
  let feedStale = false
  let socket: WebSocketLike | null = null
  let epoch = 0
  let intentionalClose = false
  let closedByPageHide = false
  let disposed = false

  let reconnectAttempt = 0
  let handshakeFailures = 0
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let watchdogTimer: ReturnType<typeof setTimeout> | null = null

  let isRecoveringSnapshot = false
  let snapshotAbortController: AbortController | null = null
  let bufferedPositions: TelemetryReading[] = []

  const diagnostics: WsDiagnostics = {
    invalidJsonCount: 0,
    invalidMessageCount: 0,
    bufferedOverflowCount: 0,
    reconnectAttempts: 0,
  }

  function setState(next: WsConnectionState): void {
    if (state === next) {
      return
    }
    state = next
    callbacks.onConnectionStateChange?.(next)
  }

  function setFeedStale(next: boolean): void {
    if (feedStale === next) {
      return
    }
    feedStale = next
    callbacks.onFeedWarningChange?.(next)
  }

  function clearReconnectTimer(): void {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
  }

  function clearWatchdogTimer(): void {
    if (watchdogTimer !== null) {
      clearTimeout(watchdogTimer)
      watchdogTimer = null
    }
  }

  function resetWatchdog(): void {
    clearWatchdogTimer()
    setFeedStale(false)
    watchdogTimer = setTimeout(() => {
      if (state === 'connected' && !disposed) {
        setFeedStale(true)
      }
    }, inactivityTimeoutMs)
  }

  function abortSnapshotRecovery(): void {
    if (snapshotAbortController) {
      snapshotAbortController.abort()
      snapshotAbortController = null
    }
    isRecoveringSnapshot = false
    bufferedPositions = []
  }

  function detachSocket(ws: WebSocketLike | null): void {
    if (!ws) {
      return
    }
    ws.onopen = null
    ws.onmessage = null
    ws.onerror = null
    ws.onclose = null
  }

  function scheduleReconnect(): void {
    if (intentionalClose || disposed || reconnectTimer !== null) {
      return
    }
    const delayIdx = Math.min(reconnectAttempt, reconnectDelaysMs.length - 1)
    const delayMs = reconnectDelaysMs[delayIdx]
    reconnectAttempt += 1
    diagnostics.reconnectAttempts += 1
    setState('reconnecting')

    const scheduledEpoch = epoch
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      if (scheduledEpoch !== epoch || intentionalClose || disposed) {
        return
      }
      openSocket(true)
    }, delayMs)
  }

  async function runSnapshotRecovery(
    ws: WebSocketLike,
    activeEpoch: number,
  ): Promise<void> {
    if (!restClient) {
      reconnectAttempt = 0
      setState('connected')
      resetWatchdog()
      return
    }

    abortSnapshotRecovery()
    isRecoveringSnapshot = true
    const controller = new AbortController()
    snapshotAbortController = controller

    try {
      const snapshot = await restClient.getLatestPositions({
        signal: controller.signal,
      })

      if (
        activeEpoch !== epoch ||
        socket !== ws ||
        controller.signal.aborted ||
        disposed
      ) {
        return
      }

      const pending = bufferedPositions
      isRecoveringSnapshot = false
      bufferedPositions = []
      snapshotAbortController = null

      reconnectAttempt = 0
      setState('connected')
      resetWatchdog()

      callbacks.onSnapshot?.(snapshot)
      for (const reading of pending) {
        if (activeEpoch !== epoch || disposed) {
          return
        }
        callbacks.onPosition?.(reading)
      }
    } catch (error) {
      if (
        activeEpoch !== epoch ||
        controller.signal.aborted ||
        intentionalClose ||
        disposed
      ) {
        return
      }

      isRecoveringSnapshot = false
      bufferedPositions = []
      snapshotAbortController = null

      const err =
        error instanceof Error
          ? error
          : new Error('Snapshot recovery failed')
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        disconnect()
        setFeedStale(true)
        callbacks.onError?.(err)
        return
      }
      callbacks.onError?.(err)

      // Close the socket so normal exponential backoff retries recovery
      if (socket === ws) {
        detachSocket(ws)
        socket = null
        try {
          ws.close(1011, 'Snapshot recovery failed')
        } catch {
          // Ignore close errors
        }
        scheduleReconnect()
      }
    }
  }

  function handleMessage(
    ws: WebSocketLike,
    activeEpoch: number,
    data: unknown,
  ): void {
    if (activeEpoch !== epoch || socket !== ws || disposed) {
      return
    }

    if (typeof data !== 'string') {
      diagnostics.invalidMessageCount += 1
      callbacks.onInvalidMessage?.('validation_error', {
        reason: 'Non-string WebSocket frame',
      })
      return
    }

    let raw: unknown
    try {
      raw = JSON.parse(data)
    } catch (error) {
      diagnostics.invalidJsonCount += 1
      callbacks.onInvalidMessage?.('invalid_json', error)
      return
    }

    const parsed = wsMessageSchema.safeParse(raw)
    if (!parsed.success) {
      diagnostics.invalidMessageCount += 1
      callbacks.onInvalidMessage?.('validation_error', parsed.error.issues)
      return
    }

    if (state === 'connected') {
      resetWatchdog()
    }

    if (parsed.data.type === 'heartbeat') {
      callbacks.onHeartbeat?.(
        parsed.data.server_time,
        Date.parse(parsed.data.server_time),
      )
      return
    }

    if (isRecoveringSnapshot) {
      if (bufferedPositions.length >= maxBufferSize) {
        diagnostics.bufferedOverflowCount += 1
        void runSnapshotRecovery(ws, activeEpoch)
        return
      }
      bufferedPositions.push(parsed.data.data)
      return
    }

    callbacks.onPosition?.(parsed.data.data)
  }

  function handlePageHide(): void {
    if (disposed || intentionalClose) {
      return
    }
    closedByPageHide = true
    disconnect()
  }

  function handlePageShow(event: { persisted?: boolean }): void {
    if (disposed) {
      return
    }
    if (event.persisted || closedByPageHide) {
      closedByPageHide = false
      if (socket === null && state === 'disconnected') {
        intentionalClose = false
        openSocket(false)
      }
    }
  }

  function attachPageLifecycle(): void {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline)
      window.addEventListener('pagehide', handlePageHide)
      window.addEventListener('pageshow', handlePageShow as EventListener)
    }
  }

  function detachPageLifecycle(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('pagehide', handlePageHide)
      window.removeEventListener('pageshow', handlePageShow as EventListener)
    }
  }

  function handleOnline(): void {
    if (!disposed && !intentionalClose && socket === null) {
      handshakeFailures = 0
      reconnectAttempt = 0
      openSocket(false)
    }
  }

  async function handleHandshakeFailure(closedEpoch: number): Promise<void> {
    let restReachable = false
    if (restClient) {
      try {
        await restClient.getLatestPositions()
        restReachable = true
      } catch (error) {
        if (closedEpoch !== epoch || disposed) return
        if (error instanceof ApiClientError && (error.status === 401 || error.status === 403)) {
          disconnect()
          setFeedStale(true)
          callbacks.onError?.(error)
          return
        }
      }
    }
    if (closedEpoch !== epoch || disposed || intentionalClose) return
    if (restReachable && handshakeFailures >= RECONNECT_BACKOFF_MS.length) {
      setState('disconnected')
      setFeedStale(true)
      callbacks.onError?.(new Error('WebSocket handshake unavailable after repeated attempts'))
      return
    }
    scheduleReconnect()
  }

  function openSocket(isReconnect: boolean): void {
    if (disposed || socket !== null) {
      return
    }

    clearReconnectTimer()
    epoch += 1
    const activeEpoch = epoch
    setState(isReconnect ? 'reconnecting' : 'connecting')

    const ws = createWebSocket(url)
    socket = ws
    let opened = false
    attachPageLifecycle()

    ws.onopen = () => {
      if (activeEpoch !== epoch || socket !== ws || disposed) {
        return
      }
      opened = true
      handshakeFailures = 0
      void runSnapshotRecovery(ws, activeEpoch)
    }

    ws.onmessage = (event) => {
      handleMessage(ws, activeEpoch, event.data)
    }

    ws.onerror = () => {
      if (activeEpoch !== epoch || socket !== ws || disposed) {
        return
      }
      callbacks.onError?.(new Error('WebSocket connection error'))
    }

    ws.onclose = (event) => {
      if (activeEpoch !== epoch || socket !== ws) {
        return
      }
      detachSocket(ws)
      socket = null
      abortSnapshotRecovery()
      clearWatchdogTimer()
      setFeedStale(false)

      if (intentionalClose || disposed) {
        setState('disconnected')
      } else if (event?.code === 4401 || event?.code === 4403) {
        setState('disconnected')
        setFeedStale(true)
        intentionalClose = true
        callbacks.onError?.(new ApiClientError(
          'WebSocket access rejected',
          'HTTP_ERROR',
          { status: event.code === 4401 ? 401 : 403 },
        ))
      } else if (!opened && event?.code !== 1000) {
        handshakeFailures += 1
        if (event?.code === 1006) void handleHandshakeFailure(activeEpoch)
        else scheduleReconnect()
      } else {
        scheduleReconnect()
      }
    }
  }

  function disconnect(): void {
    intentionalClose = true
    epoch += 1
    reconnectAttempt = 0
    handshakeFailures = 0
    clearReconnectTimer()
    clearWatchdogTimer()
    if (!closedByPageHide) {
      detachPageLifecycle()
    }
    setFeedStale(false)
    abortSnapshotRecovery()

    const activeWs = socket
    socket = null
    if (activeWs) {
      detachSocket(activeWs)
      try {
        activeWs.close(1000, 'Client disconnect')
      } catch {
        // Ignore close errors
      }
    }

    setState('disconnected')
  }

  return {
    connect() {
      if (disposed || socket !== null) {
        return
      }
      closedByPageHide = false
      intentionalClose = false
      openSocket(false)
    },

    disconnect,

    dispose() {
      disposed = true
      closedByPageHide = false
      detachPageLifecycle()
      disconnect()
      callbacks = {}
    },

    getState: () => state,

    isFeedStale: () => feedStale,

    getDiagnostics: () => ({ ...diagnostics }),
  }
}
