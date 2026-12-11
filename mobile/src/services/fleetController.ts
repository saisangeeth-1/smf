import { AppState } from 'react-native'
import { checkAuthSession } from '../services/authClient'
import { LiveFleetDataSource } from '../services/liveFleetDataSource'
import {
  MockFleetDataSource,
  type FleetSizeOption,
  type PlaybackSpeed,
} from '../services/mockFleetDataSource'
import { ApiClientError } from '../services/restClient'
import { useFleetStore } from '../stores/fleetStore'

let generation = 0
let activeMock: MockFleetDataSource | null = null
let activeLive: LiveFleetDataSource | null = null
let unsubList: (() => void)[] = []
let alertTimer: ReturnType<typeof setInterval> | null = null
let appStateSub: { remove: () => void } | null = null

export function getActiveMockSource(): MockFleetDataSource | null {
  return activeMock
}

export function setMockFleetSize(size: FleetSizeOption): void {
  useFleetStore.getState().setMockFleetSizeState(size)
  activeMock?.setFleetSize(size)
}

export function setMockPlaybackSpeed(speed: PlaybackSpeed): void {
  useFleetStore.getState().setMockPlaybackSpeedState(speed)
  activeMock?.setPlaybackSpeed(speed)
}

export function stopFleetController(): void {
  generation += 1
  for (const unsub of unsubList) unsub()
  unsubList = []
  activeMock?.stop()
  activeMock = null
  activeLive?.stop()
  activeLive = null
  if (alertTimer) {
    clearInterval(alertTimer)
    alertTimer = null
  }
  appStateSub?.remove()
  appStateSub = null
}

export async function startFleetController(): Promise<void> {
  stopFleetController()
  const startedGeneration = generation
  const store = useFleetStore.getState()

  if (store.dataSourceMode === 'mock') {
    const mock = new MockFleetDataSource(
      store.mockFleetSize,
      store.mockPlaybackSpeed,
    )
    activeMock = mock
    store.setConnectionStatus('mock')
    store.setFeedStale(false)
    store.setAuthState('authenticated', 'Demo Mode')
    store.setBusRoutes(mock.getBusRoutes())
    store.setBusRouteIds(mock.getBusRouteIds())
    store.setRoutes(mock.getRoutes())

    unsubList.push(
      mock.onFleetChange(({ busIds, busRoutes, busRouteIds }) => {
        const s = useFleetStore.getState()
        s.setBusRoutes(busRoutes)
        s.setBusRouteIds(busRouteIds)
        s.pruneBusesToIds(new Set(busIds))
      }),
      mock.subscribe((reading) => {
        useFleetStore.getState().ingestReading(reading)
      }),
    )
    mock.start()
  } else {
    store.setConnectionStatus('connecting')
    const session = await checkAuthSession(store.apiBaseUrl).catch(() => null)
    if (startedGeneration !== generation) return
    if (!session) {
      store.setAuthState('unauthenticated', null)
      store.setConnectionStatus('disconnected')
      return
    }
    store.setAuthState('authenticated', session.username)
    const live = new LiveFleetDataSource(store.apiBaseUrl)
    activeLive = live

    unsubList.push(
      live.onConnectionStateChange((status) => {
        useFleetStore.getState().setConnectionStatus(status)
      }),
      live.onFeedWarningChange((stale) => {
        useFleetStore.getState().setFeedStale(stale)
      }),
      live.onServerTime((offset) => {
        useFleetStore.getState().setServerOffsetMs(offset)
      }),
      live.onBusRoutesChange((routes) => {
        useFleetStore.getState().setBusRoutes(routes)
      }),
      live.onBusRegistrationsChange((regs) => {
        useFleetStore.getState().setBusRegistrations(regs)
      }),
      live.onError((err) => {
        if (err instanceof ApiClientError && err.status === 401) {
          useFleetStore.getState().resetFleet()
          useFleetStore.getState().setAuthState('unauthenticated', null)
          stopFleetController()
        }
      }),
      live.subscribe((reading) => {
        useFleetStore.getState().ingestReading(reading)
      }),
    )
    live.start()

    appStateSub = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        activeLive?.reconnect()
      }
    })
  }

  alertTimer = setInterval(() => {
    useFleetStore.getState().evaluateAlerts(Date.now())
  }, 1000)
}
