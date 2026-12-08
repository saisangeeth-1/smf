import { create } from 'zustand'
import type { ConnectionStatus, FleetRoute } from '../services/FleetDataSource'
import type { TelemetryReading } from '../types/telemetry'
import type { BusStatus } from '../utils/status'
import { evaluateIngest, type IngestCounters } from './ingestRules'

export const MAX_TRAIL_POINTS = 30

export type TrailPoint = [number, number]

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
  routes: FleetRoute[]
  trails: Record<string, TrailPoint[]>
  counters: IngestCounters
  connectionStatus: ConnectionStatus
  serverOffsetMs: number
  selectedBusId: string | null
  followBus: boolean
  statusFilter: BusStatus | null
  ingestReading: (raw: unknown) => void
  setBusRoutes: (routes: Record<string, string>) => void
  setBusRouteIds: (routeIds: Record<string, string>) => void
  setRoutes: (routes: FleetRoute[]) => void
  setConnectionStatus: (status: ConnectionStatus) => void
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
  routes: [],
  trails: {},
  counters: { ...INITIAL_COUNTERS },
  connectionStatus: 'mock',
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

  setBusRoutes: (busRoutes) => set({ busRoutes }),

  setBusRouteIds: (busRouteIds) => set({ busRouteIds }),

  setRoutes: (routes) => set({ routes }),

  setConnectionStatus: (connectionStatus) => set({ connectionStatus }),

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

      const selectedStillExists =
        state.selectedBusId !== null && keepIds.has(state.selectedBusId)

      return {
        buses: nextBuses,
        trails: nextTrails,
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
      trails: {},
      counters: { ...INITIAL_COUNTERS },
      selectedBusId: null,
      followBus: false,
      statusFilter: null,
    }),
}))
