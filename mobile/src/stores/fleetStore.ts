import { create } from 'zustand'
import type {
  FleetSizeOption,
  PlaybackSpeed,
} from '../services/mockFleetDataSource'
import type {
  ConnectionStatus,
  DataSourceMode,
  FleetRoute,
} from '../services/FleetDataSource'
import type { TelemetryReading } from '../types/telemetry'
import {
  evaluateAlertTransitions,
  MAX_ALERTS,
  type FleetAlert,
} from '../utils/alerts'
import type { BusStatus } from '../utils/status'
import { evaluateIngest, type IngestCounters } from './ingestRules'

export const MAX_TRAIL_POINTS = 30
export type TrailPoint = [number, number]
export type ThemePreference = 'system' | 'light' | 'dark'
export type AuthState = 'unknown' | 'authenticated' | 'unauthenticated'

const INITIAL_COUNTERS: IngestCounters = {
  accepted: 0,
  invalid: 0,
  duplicate: 0,
  outOfOrder: 0,
  gpsInvalid: 0,
}

interface FleetState {
  buses: Record<string, TelemetryReading>
  busRoutes: Record<string, string>
  busRouteIds: Record<string, string>
  busRegistrations: Record<string, string>
  routes: FleetRoute[]
  trails: Record<string, TrailPoint[]>
  counters: IngestCounters
  alerts: FleetAlert[]
  lastStatusByBus: Record<string, BusStatus>
  lastAlertAtByKey: Record<string, number>
  connectionStatus: ConnectionStatus
  feedStale: boolean
  serverOffsetMs: number
  selectedBusId: string | null
  followBus: boolean
  statusFilter: BusStatus | null
  dataSourceMode: DataSourceMode
  apiBaseUrl: string
  themePreference: ThemePreference
  mockFleetSize: FleetSizeOption
  mockPlaybackSpeed: PlaybackSpeed
  authState: AuthState
  authUsername: string | null
  ingestReading: (raw: unknown) => void
  setBusRoutes: (busRoutes: Record<string, string>) => void
  setBusRouteIds: (busRouteIds: Record<string, string>) => void
  setBusRegistrations: (registrations: Record<string, string>) => void
  setRoutes: (routes: FleetRoute[]) => void
  pruneBusesToIds: (validIds: Set<string>) => void
  setConnectionStatus: (status: ConnectionStatus) => void
  setFeedStale: (stale: boolean) => void
  setServerOffsetMs: (offsetMs: number) => void
  selectBus: (busId: string | null) => void
  setFollowBus: (follow: boolean) => void
  setStatusFilter: (filter: BusStatus | null) => void
  setDataSourceMode: (mode: DataSourceMode) => void
  setApiBaseUrl: (url: string) => void
  setThemePreference: (pref: ThemePreference) => void
  setMockFleetSizeState: (size: FleetSizeOption) => void
  setMockPlaybackSpeedState: (speed: PlaybackSpeed) => void
  setAuthState: (state: AuthState, username?: string | null) => void
  evaluateAlerts: (nowMs: number) => void
  markAlertRead: (alertId: string) => void
  markAllAlertsRead: () => void
  clearAlerts: () => void
  resetFleet: () => void
}

export const useFleetStore = create<FleetState>((set) => ({
  buses: {},
  busRoutes: {},
  busRouteIds: {},
  busRegistrations: {},
  routes: [],
  trails: {},
  counters: { ...INITIAL_COUNTERS },
  alerts: [],
  lastStatusByBus: {},
  lastAlertAtByKey: {},
  connectionStatus: 'mock',
  feedStale: false,
  serverOffsetMs: 0,
  selectedBusId: null,
  followBus: false,
  statusFilter: null,
  dataSourceMode: 'mock',
  apiBaseUrl: 'http://127.0.0.1:8000',
  themePreference: 'system',
  mockFleetSize: 120,
  mockPlaybackSpeed: 1,
  authState: 'authenticated',
  authUsername: null,

  ingestReading: (raw) =>
    set((state) => {
      const busIdGuess =
        raw && typeof raw === 'object' && 'bus_id' in raw
          ? (raw as { bus_id?: unknown }).bus_id
          : undefined
      const existing =
        typeof busIdGuess === 'string' ? state.buses[busIdGuess] : undefined

      const decision = evaluateIngest(raw, existing)
      if (decision.status === 'rejected') {
        return {
          counters: {
            ...state.counters,
            [decision.reason]: state.counters[decision.reason] + 1,
          },
        }
      }

      const { reading, addToTrail, gpsInvalid } = decision
      const nextTrails = { ...state.trails }
      if (addToTrail) {
        const prevTrail = state.trails[reading.bus_id] ?? []
        const point: TrailPoint = [reading.longitude, reading.latitude]
        nextTrails[reading.bus_id] = [...prevTrail, point].slice(-MAX_TRAIL_POINTS)
      }

      return {
        buses: { ...state.buses, [reading.bus_id]: reading },
        trails: nextTrails,
        counters: {
          ...state.counters,
          accepted: state.counters.accepted + 1,
          gpsInvalid: state.counters.gpsInvalid + (gpsInvalid ? 1 : 0),
        },
      }
    }),

  setBusRoutes: (busRoutes) => set({ busRoutes }),
  setBusRouteIds: (busRouteIds) => set({ busRouteIds }),
  setBusRegistrations: (busRegistrations) => set({ busRegistrations }),
  setRoutes: (routes) => set({ routes }),

  pruneBusesToIds: (validIds) =>
    set((state) => {
      const nextBuses: Record<string, TelemetryReading> = {}
      const nextTrails: Record<string, TrailPoint[]> = {}
      for (const [id, r] of Object.entries(state.buses)) {
        if (validIds.has(id)) nextBuses[id] = r
      }
      for (const [id, t] of Object.entries(state.trails)) {
        if (validIds.has(id)) nextTrails[id] = t
      }
      const selectedStillValid =
        state.selectedBusId === null || validIds.has(state.selectedBusId)
      return {
        buses: nextBuses,
        trails: nextTrails,
        selectedBusId: selectedStillValid ? state.selectedBusId : null,
        followBus: selectedStillValid ? state.followBus : false,
      }
    }),

  setConnectionStatus: (connectionStatus) => set({ connectionStatus }),
  setFeedStale: (feedStale) => set({ feedStale }),
  setServerOffsetMs: (serverOffsetMs) => set({ serverOffsetMs }),
  selectBus: (selectedBusId) =>
    set((state) => ({
      selectedBusId,
      followBus: selectedBusId === null ? false : state.followBus,
    })),
  setFollowBus: (followBus) => set({ followBus }),
  setStatusFilter: (statusFilter) => set({ statusFilter }),
  setDataSourceMode: (dataSourceMode) =>
    set({
      dataSourceMode,
      authState: dataSourceMode === 'mock' ? 'authenticated' : 'unknown',
      buses: {},
      trails: {},
      selectedBusId: null,
      followBus: false,
      routes: [],
      busRoutes: {},
      busRouteIds: {},
      busRegistrations: {},
    }),
  setApiBaseUrl: (apiBaseUrl) => set({ apiBaseUrl: apiBaseUrl.trim().replace(/\/+$/, '') }),
  setThemePreference: (themePreference) => set({ themePreference }),
  setMockFleetSizeState: (mockFleetSize) => set({ mockFleetSize }),
  setMockPlaybackSpeedState: (mockPlaybackSpeed) => set({ mockPlaybackSpeed }),
  setAuthState: (authState, authUsername = null) => set({ authState, authUsername }),

  evaluateAlerts: (nowMs) =>
    set((state) => {
      const result = evaluateAlertTransitions({
        buses: state.buses,
        busRoutes: state.busRoutes,
        prevStatuses: state.lastStatusByBus,
        lastAlertAtByKey: state.lastAlertAtByKey,
        nowMs,
        serverOffsetMs: state.serverOffsetMs,
      })
      if (result.alerts.length === 0) {
        return {
          lastStatusByBus: result.nextStatuses,
          lastAlertAtByKey: result.nextLastAlertAtByKey,
        }
      }
      return {
        lastStatusByBus: result.nextStatuses,
        lastAlertAtByKey: result.nextLastAlertAtByKey,
        alerts: [...result.alerts.reverse(), ...state.alerts].slice(0, MAX_ALERTS),
      }
    }),

  markAlertRead: (alertId) =>
    set((state) => ({
      alerts: state.alerts.map((a) => (a.id === alertId ? { ...a, read: true } : a)),
    })),

  markAllAlertsRead: () =>
    set((state) => ({
      alerts: state.alerts.map((a) => (a.read ? a : { ...a, read: true })),
    })),

  clearAlerts: () => set({ alerts: [] }),

  resetFleet: () =>
    set({
      buses: {},
      trails: {},
      counters: { ...INITIAL_COUNTERS },
      alerts: [],
      lastStatusByBus: {},
      lastAlertAtByKey: {},
      selectedBusId: null,
      followBus: false,
    }),
}))
