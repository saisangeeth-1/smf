import { create } from 'zustand'
import type { ConnectionStatus, FleetRoute } from '../services/FleetDataSource'
import { telemetryReadingSchema, type TelemetryReading } from '../types/telemetry'

export const MAX_TRAIL_POINTS = 30

export type TrailPoint = [number, number]

interface FleetState {
  buses: Record<string, TelemetryReading>
  busRoutes: Record<string, string>
  busRouteIds: Record<string, string>
  routes: FleetRoute[]
  trails: Record<string, TrailPoint[]>
  connectionStatus: ConnectionStatus
  serverOffsetMs: number
  selectedBusId: string | null
  followBus: boolean
  ingestReading: (raw: unknown) => void
  setBusRoutes: (routes: Record<string, string>) => void
  setBusRouteIds: (routeIds: Record<string, string>) => void
  setRoutes: (routes: FleetRoute[]) => void
  setConnectionStatus: (status: ConnectionStatus) => void
  selectBus: (busId: string | null) => void
  setFollowBus: (follow: boolean) => void
  clearTrail: (busId: string) => void
  clear: () => void
}

export const useFleetStore = create<FleetState>((set) => ({
  buses: {},
  busRoutes: {},
  busRouteIds: {},
  routes: [],
  trails: {},
  connectionStatus: 'mock',
  serverOffsetMs: 0,
  selectedBusId: null,
  followBus: false,

  ingestReading: (raw: unknown) => {
    const parsed = telemetryReadingSchema.safeParse(raw)
    if (!parsed.success) {
      console.warn('Dropped invalid telemetry reading:', parsed.error.issues)
      return
    }

    const reading = parsed.data
    set((state) => {
      const existing = state.buses[reading.bus_id]

      // Duplicate: same device_id + sequence already applied -> ignore
      if (
        existing &&
        existing.device_id === reading.device_id &&
        existing.sequence === reading.sequence
      ) {
        return state
      }

      // Out of order: older fix_time than stored reading -> ignore
      if (
        existing &&
        Date.parse(reading.fix_time) < Date.parse(existing.fix_time)
      ) {
        return state
      }

      // Invalid GPS: update status/timestamps without moving coordinates or trail
      if (!reading.gps_valid) {
        const nextReading: TelemetryReading = existing
          ? {
              ...reading,
              latitude: existing.latitude,
              longitude: existing.longitude,
            }
          : reading

        return {
          buses: {
            ...state.buses,
            [reading.bus_id]: nextReading,
          },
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
      }
    })
  },

  setBusRoutes: (busRoutes) => set({ busRoutes }),

  setBusRouteIds: (busRouteIds) => set({ busRouteIds }),

  setRoutes: (routes) => set({ routes }),

  setConnectionStatus: (connectionStatus) => set({ connectionStatus }),

  selectBus: (selectedBusId) => set({ selectedBusId }),

  setFollowBus: (followBus) => set({ followBus }),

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
      selectedBusId: null,
      followBus: false,
    }),
}))
