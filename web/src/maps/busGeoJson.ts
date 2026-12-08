import type { Feature, FeatureCollection, LineString, Point } from 'geojson'
import type { FleetRoute } from '../services/FleetDataSource'
import type { TrailPoint } from '../stores/fleetStore'
import type { TelemetryReading } from '../types/telemetry'
import { computeBusStatus, type BusStatus } from '../utils/status'
import { darkenHex, DEFAULT_ROUTE_COLOUR } from './mapConfig'
import type { DisplayPosition } from './markerSmoother'

export interface BusFeatureProperties {
  bus_id: string
  heading_deg: number
  speed_kmh: number
  status: BusStatus
  selected: boolean
}

export interface RouteFeatureProperties {
  id: string
  name: string
  colour: string
}

export interface TrailFeatureProperties {
  colour: string
}

export function busesToGeoJson(
  buses: Record<string, TelemetryReading>,
  localNowMs: number,
  serverOffsetMs: number,
  selectedBusId: string | null,
  getPosition?: (busId: string, reading: TelemetryReading) => DisplayPosition,
): FeatureCollection<Point, BusFeatureProperties> {
  const features: Feature<Point, BusFeatureProperties>[] = Object.values(
    buses,
  ).map((reading) => {
    const pos = getPosition
      ? getPosition(reading.bus_id, reading)
      : {
          latitude: reading.latitude,
          longitude: reading.longitude,
          heading_deg: reading.heading_deg,
        }

    return {
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [pos.longitude, pos.latitude],
      },
      properties: {
        bus_id: reading.bus_id,
        heading_deg: pos.heading_deg,
        speed_kmh: reading.speed_kmh,
        status: computeBusStatus(reading, localNowMs, serverOffsetMs),
        selected: reading.bus_id === selectedBusId,
      },
    }
  })

  return {
    type: 'FeatureCollection',
    features,
  }
}

export function routesToGeoJson(
  routes: FleetRoute[],
): FeatureCollection<LineString, RouteFeatureProperties> {
  return {
    type: 'FeatureCollection',
    features: routes.map((route) => ({
      type: 'Feature',
      geometry: route.geometry,
      properties: {
        id: route.id,
        name: route.name,
        colour: route.colour ?? DEFAULT_ROUTE_COLOUR,
      },
    })),
  }
}

export function trailToGeoJson(
  points: TrailPoint[] | undefined,
  routeColour: string,
): FeatureCollection<LineString, TrailFeatureProperties> {
  if (!points || points.length < 2) {
    return {
      type: 'FeatureCollection',
      features: [],
    }
  }

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: points,
        },
        properties: {
          colour: darkenHex(routeColour),
        },
      },
    ],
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
