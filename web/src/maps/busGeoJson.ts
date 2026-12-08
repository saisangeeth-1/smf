import type { Feature, FeatureCollection, Point } from 'geojson'
import type { TelemetryReading } from '../types/telemetry'
import { computeBusStatus, type BusStatus } from '../utils/status'

export interface BusFeatureProperties {
  bus_id: string
  heading_deg: number
  speed_kmh: number
  status: BusStatus
  selected: boolean
}

export function busesToGeoJson(
  buses: Record<string, TelemetryReading>,
  localNowMs: number,
  serverOffsetMs: number,
  selectedBusId: string | null,
): FeatureCollection<Point, BusFeatureProperties> {
  const features: Feature<Point, BusFeatureProperties>[] = Object.values(
    buses,
  ).map((reading) => ({
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: [reading.longitude, reading.latitude],
    },
    properties: {
      bus_id: reading.bus_id,
      heading_deg: reading.heading_deg,
      speed_kmh: reading.speed_kmh,
      status: computeBusStatus(reading, localNowMs, serverOffsetMs),
      selected: reading.bus_id === selectedBusId,
    },
  }))

  return {
    type: 'FeatureCollection',
    features,
  }
}

/**
 * Draws a north-facing directional marker in the given status colour so
 * MapLibre `icon-rotate` aligns directly with `heading_deg`.
 */
export function createBusMarkerImage(color: string, size = 36): ImageData {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Could not get 2D context for bus marker icon')
  }

  const cx = size / 2
  const cy = size / 2
  const radius = size * 0.38

  // Outer white halo for contrast against map tiles
  ctx.beginPath()
  ctx.arc(cx, cy, radius + 2, 0, Math.PI * 2)
  ctx.fillStyle = '#FFFFFF'
  ctx.fill()

  // Status-coloured circle
  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  ctx.fillStyle = color
  ctx.fill()

  // North-pointing chevron inside the marker
  ctx.beginPath()
  ctx.moveTo(cx, cy - radius * 0.62)
  ctx.lineTo(cx + radius * 0.48, cy + radius * 0.42)
  ctx.lineTo(cx, cy + radius * 0.14)
  ctx.lineTo(cx - radius * 0.48, cy + radius * 0.42)
  ctx.closePath()
  ctx.fillStyle = '#FFFFFF'
  ctx.fill()

  return ctx.getImageData(0, 0, size, size)
}
