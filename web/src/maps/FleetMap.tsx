import {
  Map,
  NavigationControl,
  type ErrorEvent,
  type GeoJSONSource,
} from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useRef } from 'react'
import { useFleetStore } from '../stores/fleetStore'
import { busesToGeoJson, createBusMarkerImage } from './busGeoJson'
import {
  BUS_ICON_ID,
  BUS_LAYER_ID,
  BUS_SOURCE_ID,
  DEFAULT_MAP_VIEW,
  MAP_STYLE_URL,
} from './mapConfig'

export function FleetMap() {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<Map | null>(null)
  const isLoadedRef = useRef(false)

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
      if (!map.hasImage(BUS_ICON_ID)) {
        map.addImage(BUS_ICON_ID, createBusMarkerImage())
      }

      if (!map.getSource(BUS_SOURCE_ID)) {
        map.addSource(BUS_SOURCE_ID, {
          type: 'geojson',
          data: busesToGeoJson(useFleetStore.getState().buses),
        })
      }

      if (!map.getLayer(BUS_LAYER_ID)) {
        map.addLayer({
          id: BUS_LAYER_ID,
          type: 'symbol',
          source: BUS_SOURCE_ID,
          layout: {
            'icon-image': BUS_ICON_ID,
            'icon-size': 0.9,
            'icon-rotate': ['get', 'heading_deg'],
            'icon-rotation-alignment': 'map',
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          },
        })
      }

      isLoadedRef.current = true
    })

    map.on('error', (event: ErrorEvent) => {
      console.warn('MapLibre error:', event.error)
    })

    const unsubscribe = useFleetStore.subscribe((state) => {
      if (!isLoadedRef.current) {
        return
      }
      const source = map.getSource(BUS_SOURCE_ID) as
        | GeoJSONSource
        | undefined
      if (source) {
        source.setData(busesToGeoJson(state.buses))
      }
    })

    return () => {
      unsubscribe()
      isLoadedRef.current = false
      map.remove()
      mapRef.current = null
    }
  }, [])

  return (
    <div
      ref={containerRef}
      className="h-full w-full"
      aria-label="Live fleet map"
    />
  )
}
