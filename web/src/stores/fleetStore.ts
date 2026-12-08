import { create } from 'zustand'
import type { ConnectionStatus } from '../services/FleetDataSource'
import { telemetryReadingSchema, type TelemetryReading } from '../types/telemetry'

interface FleetState {
  buses: Record<string, TelemetryReading>
  busRoutes: Record<string, string>
  connectionStatus: ConnectionStatus
  serverOffsetMs: number
  selectedBusId: string | null
  followBus: boolean
  ingestReading: (raw: unknown) => void
  setBusRoutes: (routes: Record<string, string>) => void
  setConnectionStatus: (status: ConnectionStatus) => void
  selectBus: (busId: string | null) => void
  setFollowBus: (follow: boolean) => void
  clear: () => void
}

export const useFleetStore = create<FleetState>((set) => ({
  buses: {},
  busRoutes: {},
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
    set((state) => ({
      buses: {
        ...state.buses,
        [reading.bus_id]: reading,
      },
    }))
  },

  setBusRoutes: (routes) => set({ busRoutes: routes }),

  setConnectionStatus: (connectionStatus) => set({ connectionStatus }),

  selectBus: (selectedBusId) => set({ selectedBusId }),

  setFollowBus: (followBus) => set({ followBus }),

  clear: () =>
    set({
      buses: {},
      selectedBusId: null,
      followBus: false,
    }),
}))
