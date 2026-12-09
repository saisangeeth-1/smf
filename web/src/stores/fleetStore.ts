import { create } from 'zustand'
import type { ConnectionStatus, FleetRoute } from '../services/FleetDataSource'
import type { TelemetryReading } from '../types/telemetry'
import {
  evaluateAlertTransitions,
  MAX_ALERTS,
  type FleetAlert,
} from '../utils/alerts'
import type { BusStatus } from '../utils/status'
import { evaluateIngest, type IngestCounters } from './ingestRules'

export const MAX_TRAIL_POINTS = 30
export const MAX_TOASTS = 3
export const TOAST_TTL_MS = 6000

export type TrailPoint = [number, number]

export interface FleetToast {
  id: string
  type: 'stale' | 'offline'
  message: string
  createdAt: number
}

const INITIAL_COUNTERS: IngestCounters = {
  accepted: 0,
  invalid: 0,
  duplicate: 0,
  outOfOrder: 0,
  gpsInvalid: 0,
}

function buildToastsFromAlerts(
  alerts: FleetAlert[],
  nowMs: number,
): FleetToast[] {
  const toastAlerts = alerts.filter(
    (a): a is FleetAlert & { type: 'stale' | 'offline' } =>
      a.type === 'stale' || a.type === 'offline',
  )

  if (toastAlerts.length === 0) {
    return []
  }

  if (toastAlerts.length > MAX_TOASTS) {
    const allOffline = toastAlerts.every((a) => a.type === 'offline')
    const allStale = toastAlerts.every((a) => a.type === 'stale')
    const type: 'stale' | 'offline' = allStale ? 'stale' : 'offline'
    const message = allOffline
      ? `${toastAlerts.length} buses went offline`
      : allStale
        ? `${toastAlerts.length} buses lost GPS fix`
        : `${toastAlerts.length} buses went stale/offline`

    return [
      {
        id: `burst-${type}-${nowMs}`,
        type,
        message,
        createdAt: nowMs,
      },
    ]
  }

  return toastAlerts.map((a) => ({
    id: `toast-${a.id}`,
    type: a.type,
    message: a.message,
    createdAt: nowMs,
  }))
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
  toasts: FleetToast[]
  lastStatusByBus: Record<string, BusStatus>
  lastAlertAtByKey: Record<string, number>
  connectionStatus: ConnectionStatus
  feedStale: boolean
  serverOffsetMs: number
  selectedBusId: string | null
  followBus: boolean
  statusFilter: BusStatus | null
  ingestReading: (raw: unknown) => void
  evaluateAlerts: (nowMs: number) => void
  markAlertRead: (alertId: string) => void
  markAllAlertsRead: () => void
  clearAlerts: () => void
  dismissToast: (toastId: string) => void
  pruneExpiredToasts: (nowMs: number) => void
  setBusRoutes: (routes: Record<string, string>) => void
  setBusRouteIds: (routeIds: Record<string, string>) => void
  setBusRegistrations: (registrations: Record<string, string>) => void
  setRoutes: (routes: FleetRoute[]) => void
  setConnectionStatus: (status: ConnectionStatus) => void
  setFeedStale: (stale: boolean) => void
  setServerOffsetMs: (offsetMs: number) => void
  selectBus: (busId: string | null) => void
  setFollowBus: (follow: boolean) => void
  setStatusFilter: (filter: BusStatus | null) => void
  pruneBusesToIds: (keepIds: Set<string>) => void
  clearTrail: (busId: string) => void
  clear: () => void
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
  toasts: [],
  lastStatusByBus: {},
  lastAlertAtByKey: {},
  connectionStatus: 'mock',
  feedStale: false,
  serverOffsetMs: 0,
  selectedBusId: null,
  followBus: false,
  statusFilter: null,

  ingestReading: (raw: unknown) => {
    const existing =
      typeof raw === 'object' &&
      raw !== null &&
      'bus_id' in raw &&
      typeof (raw as { bus_id: unknown }).bus_id === 'string'
        ? useFleetStore.getState().buses[(raw as { bus_id: string }).bus_id]
        : undefined

    const decision = evaluateIngest(raw, existing)

    if (decision.status === 'rejected') {
      if (decision.reason === 'invalid') {
        console.warn('Dropped invalid telemetry reading:', decision.issues)
      }
      set((state) => ({
        counters: {
          ...state.counters,
          [decision.reason]: state.counters[decision.reason] + 1,
        },
      }))
      return
    }

    const { reading, addToTrail, gpsInvalid } = decision

    set((state) => {
      const nextCounters: IngestCounters = {
        ...state.counters,
        accepted: state.counters.accepted + 1,
        gpsInvalid: gpsInvalid
          ? state.counters.gpsInvalid + 1
          : state.counters.gpsInvalid,
      }

      if (!addToTrail) {
        return {
          buses: {
            ...state.buses,
            [reading.bus_id]: reading,
          },
          counters: nextCounters,
        }
      }

      const prevTrail = state.trails[reading.bus_id] ?? []
      const appendedTrail: TrailPoint[] = [
        ...prevTrail,
        [reading.longitude, reading.latitude],
      ]
      const cappedTrail =
        appendedTrail.length > MAX_TRAIL_POINTS
          ? appendedTrail.slice(-MAX_TRAIL_POINTS)
          : appendedTrail

      return {
        buses: {
          ...state.buses,
          [reading.bus_id]: reading,
        },
        trails: {
          ...state.trails,
          [reading.bus_id]: cappedTrail,
        },
        counters: nextCounters,
      }
    })
  },

  evaluateAlerts: (nowMs) =>
    set((state) => {
      const { alerts: newAlerts, nextStatuses, nextLastAlertAtByKey } =
        evaluateAlertTransitions({
          buses: state.buses,
          busRoutes: state.busRoutes,
          prevStatuses: state.lastStatusByBus,
          lastAlertAtByKey: state.lastAlertAtByKey,
          nowMs,
          serverOffsetMs: state.serverOffsetMs,
        })

      if (newAlerts.length === 0) {
        return {
          lastStatusByBus: nextStatuses,
          lastAlertAtByKey: nextLastAlertAtByKey,
        }
      }

      const combinedAlerts = [...newAlerts.reverse(), ...state.alerts].slice(
        0,
        MAX_ALERTS,
      )
      const newToasts = buildToastsFromAlerts(newAlerts, nowMs)
      const combinedToasts = [...newToasts, ...state.toasts].slice(
        0,
        MAX_TOASTS,
      )

      return {
        alerts: combinedAlerts,
        toasts: combinedToasts,
        lastStatusByBus: nextStatuses,
        lastAlertAtByKey: nextLastAlertAtByKey,
      }
    }),

  markAlertRead: (alertId) =>
    set((state) => ({
      alerts: state.alerts.map((a) =>
        a.id === alertId ? { ...a, read: true } : a,
      ),
    })),

  markAllAlertsRead: () =>
    set((state) => ({
      alerts: state.alerts.map((a) => (a.read ? a : { ...a, read: true })),
    })),

  clearAlerts: () => set({ alerts: [] }),

  dismissToast: (toastId) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== toastId),
    })),

  pruneExpiredToasts: (nowMs) =>
    set((state) => {
      if (state.toasts.length === 0) {
        return state
      }
      const kept = state.toasts.filter(
        (t) => nowMs - t.createdAt < TOAST_TTL_MS,
      )
      return kept.length === state.toasts.length ? state : { toasts: kept }
    }),

  setBusRoutes: (busRoutes) => set({ busRoutes }),

  setBusRouteIds: (busRouteIds) => set({ busRouteIds }),

  setBusRegistrations: (busRegistrations) => set({ busRegistrations }),

  setRoutes: (routes) => set({ routes }),

  setConnectionStatus: (connectionStatus) => set({ connectionStatus }),

  setFeedStale: (feedStale) => set({ feedStale }),

  setServerOffsetMs: (serverOffsetMs) => set({ serverOffsetMs }),

  selectBus: (selectedBusId) => set({ selectedBusId }),

  setFollowBus: (followBus) => set({ followBus }),

  setStatusFilter: (statusFilter) => set({ statusFilter }),

  pruneBusesToIds: (keepIds) =>
    set((state) => {
      const nextBuses: Record<string, TelemetryReading> = {}
      for (const [id, reading] of Object.entries(state.buses)) {
        if (keepIds.has(id)) {
          nextBuses[id] = reading
        }
      }

      const nextTrails: Record<string, TrailPoint[]> = {}
      for (const [id, trail] of Object.entries(state.trails)) {
        if (keepIds.has(id)) {
          nextTrails[id] = trail
        }
      }

      const nextStatuses: Record<string, BusStatus> = {}
      for (const [id, status] of Object.entries(state.lastStatusByBus)) {
        if (keepIds.has(id)) {
          nextStatuses[id] = status
        }
      }

      const nextLastAlertAtByKey: Record<string, number> = {}
      for (const [key, ts] of Object.entries(state.lastAlertAtByKey)) {
        const busId = key.split(':')[0]
        if (keepIds.has(busId)) {
          nextLastAlertAtByKey[key] = ts
        }
      }

      const selectedStillExists =
        state.selectedBusId !== null && keepIds.has(state.selectedBusId)

      return {
        buses: nextBuses,
        trails: nextTrails,
        lastStatusByBus: nextStatuses,
        lastAlertAtByKey: nextLastAlertAtByKey,
        selectedBusId: selectedStillExists ? state.selectedBusId : null,
        followBus: selectedStillExists ? state.followBus : false,
      }
    }),

  clearTrail: (busId) =>
    set((state) => {
      if (!(busId in state.trails)) {
        return state
      }
      const nextTrails = { ...state.trails }
      delete nextTrails[busId]
      return { trails: nextTrails }
    }),

  clear: () =>
    set({
      buses: {},
      busRegistrations: {},
      trails: {},
      counters: { ...INITIAL_COUNTERS },
      alerts: [],
      toasts: [],
      lastStatusByBus: {},
      lastAlertAtByKey: {},
      selectedBusId: null,
      followBus: false,
      statusFilter: null,
      feedStale: false,
      serverOffsetMs: 0,
    }),
}))
