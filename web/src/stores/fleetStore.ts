import { create } from 'zustand'
import { telemetryReadingSchema, type TelemetryReading } from '../types/telemetry'

interface FleetState {
  buses: Record<string, TelemetryReading>
  ingestReading: (raw: unknown) => void
  clear: () => void
}

export const useFleetStore = create<FleetState>((set) => ({
  buses: {},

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

  clear: () => set({ buses: {} }),
}))
