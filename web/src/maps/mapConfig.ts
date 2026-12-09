import type { BusStatus } from '../utils/status'

export const MAP_STYLE_URL_LIGHT = 'https://tiles.openfreemap.org/styles/liberty'
export const MAP_STYLE_URL_DARK = 'https://tiles.openfreemap.org/styles/dark'
export const MAP_STYLE_URL = MAP_STYLE_URL_LIGHT

/**
 * Placeholder map centre and zoom near Chennai.
 * Update with the exact college coordinates when ready.
 */
export const DEFAULT_MAP_VIEW = {
  center: [80.2257, 12.92] as [number, number],
  zoom: 11.5,
}

export const ROUTE_SOURCE_ID = 'fleet-routes'
export const ROUTE_CASING_LAYER_ID = 'fleet-routes-casing'
export const ROUTE_LAYER_ID = 'fleet-routes-layer'

export const TRAIL_SOURCE_ID = 'fleet-selected-trail'
export const TRAIL_LAYER_ID = 'fleet-selected-trail-layer'

export const BUS_SOURCE_ID = 'fleet-buses'
export const BUS_SELECTED_HALO_LAYER_ID = 'fleet-buses-selected-halo'
export const BUS_LAYER_ID = 'fleet-buses-layer'
export const BUS_LABEL_LAYER_ID = 'fleet-buses-label-layer'

export const DEFAULT_ROUTE_COLOUR = '#095644'

export const STATUS_COLORS: Record<BusStatus, string> = {
  moving: '#16A34A',
  stopped: '#D97706',
  stale: '#EA580C',
  offline: '#DC2626',
}

export function getBusIconId(status: BusStatus): string {
  return `bus-marker-${status}`
}

/**
 * Darkens a 6-digit hex colour for rendering a bus's recent trail over its
 * planned route line.
 */
export function darkenHex(hex: string, factor = 0.65): string {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) {
    return DEFAULT_ROUTE_COLOUR
  }
  const r = Math.round(parseInt(clean.slice(0, 2), 16) * factor)
  const g = Math.round(parseInt(clean.slice(2, 4), 16) * factor)
  const b = Math.round(parseInt(clean.slice(4, 6), 16) * factor)
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return DEFAULT_ROUTE_COLOUR
  }
  const toHex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}
