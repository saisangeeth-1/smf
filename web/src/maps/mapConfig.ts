import type { BusStatus } from '../utils/status'

export const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty'

/**
 * Placeholder map centre and zoom near Chennai.
 * Update with the exact college coordinates when ready.
 */
export const DEFAULT_MAP_VIEW = {
  center: [80.2257, 12.92] as [number, number],
  zoom: 11.5,
}

export const BUS_SOURCE_ID = 'fleet-buses'
export const BUS_LAYER_ID = 'fleet-buses-layer'

export const STATUS_COLORS: Record<BusStatus, string> = {
  moving: '#16A34A',
  stopped: '#D97706',
  stale: '#EA580C',
  offline: '#64748B',
}

export function getBusIconId(status: BusStatus): string {
  return `bus-marker-${status}`
}
