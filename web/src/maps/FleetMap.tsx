import {
  Map,
  NavigationControl,
  setWorkerUrl,
  type ErrorEvent,
  type GeoJSONSource,
  type MapLayerMouseEvent,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'

setWorkerUrl(workerUrl)
import { useEffect, useRef } from 'react'
import { useFleetStore } from '../stores/fleetStore'
import type { BusStatus } from '../utils/status'
import { busesToGeoJson, createBusMarkerImage } from './busGeoJson'
import {
  BUS_LAYER_ID,
  BUS_SOURCE_ID,
  DEFAULT_MAP_VIEW,
  getBusIconId,
  MAP_STYLE_URL,
  STATUS_COLORS,
} from './mapConfig'

interface FleetMapProps {
  nowMs: number
}

const ALL_STATUSES: BusStatus[] = ['moving', 'stopped', 'stale', 'offline']

export function FleetMap({ nowMs }: FleetMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<Map | null>(null)
  const isLoadedRef = useRef(false)

  const buses = useFleetStore((state) => state.buses)
  const serverOffsetMs = useFleetStore((state) => state.serverOffsetMs)
  const selectedBusId = useFleetStore((state) => state.selectedBusId)
  const followBus = useFleetStore((state) => state.followBus)

  // Initialise MapLibre ONCE
  useEffect(() => {
    const container = containerRef.current
    if (!container || mapRef.current) {
      return
    }

    const map = new Map({
      container,
      style: MAP_STYLE_URL,
      center: DEFAULT_MAP_VIEW.center,
      zoom: DEFAULT_MAP_VIEW.zoom,
    })

    map.addControl(new NavigationControl(), 'top-right')
    mapRef.current = map

    map.on('load', () => {
      for (const status of ALL_STATUSES) {
        const iconId = getBusIconId(status)
        if (!map.hasImage(iconId)) {
          map.addImage(iconId, createBusMarkerImage(STATUS_COLORS[status]))
        }
      }

      const initialState = useFleetStore.getState()
      if (!map.getSource(BUS_SOURCE_ID)) {
        map.addSource(BUS_SOURCE_ID, {
          type: 'geojson',
          data: busesToGeoJson(
            initialState.buses,
            Date.now(),
            initialState.serverOffsetMs,
            initialState.selectedBusId,
          ),
        })
      }

      if (!map.getLayer(BUS_LAYER_ID)) {
        map.addLayer({
          id: BUS_LAYER_ID,
          type: 'symbol',
          source: BUS_SOURCE_ID,
          layout: {
            'icon-image': [
              'match',
              ['get', 'status'],
              'moving',
              getBusIconId('moving'),
              'stopped',
              getBusIconId('stopped'),
              'stale',
              getBusIconId('stale'),
              'offline',
              getBusIconId('offline'),
              getBusIconId('offline'),
            ],
            'icon-size': ['case', ['get', 'selected'], 1.15, 0.9],
            'icon-rotate': ['get', 'heading_deg'],
            'icon-rotation-alignment': 'map',
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          },
        })
      }

      isLoadedRef.current = true
    })

    map.on('click', BUS_LAYER_ID, (event: MapLayerMouseEvent) => {
      const busId = event.features?.[0]?.properties?.bus_id
      if (typeof busId === 'string') {
        useFleetStore.getState().selectBus(busId)
      }
    })

    map.on('mouseenter', BUS_LAYER_ID, () => {
      map.getCanvas().style.cursor = 'pointer'
    })

    map.on('mouseleave', BUS_LAYER_ID, () => {
      map.getCanvas().style.cursor = ''
    })

    map.on('error', (event: ErrorEvent) => {
      console.warn('MapLibre error:', event.error)
    })

    return () => {
      isLoadedRef.current = false
      map.remove()
      mapRef.current = null
    }
  }, [])

  // Update GeoJSON source in place when buses, clock tick, or selection change
  useEffect(() => {
    const map = mapRef.current
    if (!map || !isLoadedRef.current) {
      return
    }
    const source = map.getSource(BUS_SOURCE_ID) as GeoJSONSource | undefined
    if (source) {
      source.setData(busesToGeoJson(buses, nowMs, serverOffsetMs, selectedBusId))
    }
  }, [buses, nowMs, serverOffsetMs, selectedBusId])

  // Recentre map ONLY when Follow bus is enabled and a bus is selected
  const followedBus = selectedBusId ? buses[selectedBusId] : undefined
  useEffect(() => {
    const map = mapRef.current
    if (!map || !isLoadedRef.current || !followBus || !followedBus) {
      return
    }
    map.easeTo({
      center: [followedBus.longitude, followedBus.latitude],
      duration: 500,
    })
  }, [followBus, followedBus])

  return (
    <div
      ref={containerRef}
      className="h-full w-full"
      aria-label="Live fleet map"
    />
  )
}
