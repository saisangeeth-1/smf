import { AlertTriangle } from 'lucide-react'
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
import { useEffect, useRef, useState } from 'react'
import { useFleetStore } from '../stores/fleetStore'
import type { BusStatus } from '../utils/status'
import {
  busesToGeoJson,
  createBusMarkerImage,
  routesToGeoJson,
  trailToGeoJson,
} from './busGeoJson'
import {
  BUS_LAYER_ID,
  BUS_SOURCE_ID,
  DEFAULT_MAP_VIEW,
  DEFAULT_ROUTE_COLOUR,
  getBusIconId,
  MAP_STYLE_URL,
  ROUTE_CASING_LAYER_ID,
  ROUTE_LAYER_ID,
  ROUTE_SOURCE_ID,
  STATUS_COLORS,
  TRAIL_LAYER_ID,
  TRAIL_SOURCE_ID,
} from './mapConfig'
import { MapLegend } from './MapLegend'
import { FRAME_INTERVAL_MS, MarkerSmoother } from './markerSmoother'

setWorkerUrl(workerUrl)

interface FleetMapProps {
  nowMs: number
}

const ALL_STATUSES: BusStatus[] = ['moving', 'stopped', 'stale', 'offline']

export function FleetMap({ nowMs }: FleetMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<Map | null>(null)
  const isLoadedRef = useRef(false)
  const smootherRef = useRef(new MarkerSmoother())

  const [showRoutes, setShowRoutes] = useState(true)
  const [mapUnavailable, setMapUnavailable] = useState(false)

  const buses = useFleetStore((state) => state.buses)
  const routes = useFleetStore((state) => state.routes)
  const busRouteIds = useFleetStore((state) => state.busRouteIds)
  const trails = useFleetStore((state) => state.trails)
  const serverOffsetMs = useFleetStore((state) => state.serverOffsetMs)
  const selectedBusId = useFleetStore((state) => state.selectedBusId)
  const followBus = useFleetStore((state) => state.followBus)

  const selectedRouteId = selectedBusId
    ? (busRouteIds[selectedBusId] ?? null)
    : null
  const selectedRouteColour =
    routes.find((r) => r.id === selectedRouteId)?.colour ?? DEFAULT_ROUTE_COLOUR

  // Initialise MapLibre ONCE
  useEffect(() => {
    const container = containerRef.current
    if (!container || mapRef.current) {
      return
    }

    let map: Map
    try {
      map = new Map({
        container,
        style: MAP_STYLE_URL,
        center: DEFAULT_MAP_VIEW.center,
        zoom: DEFAULT_MAP_VIEW.zoom,
      })
    } catch (err) {
      console.warn('Failed to initialise MapLibre:', err)
      queueMicrotask(() => setMapUnavailable(true))
      return
    }

    map.addControl(new NavigationControl(), 'top-right')
    mapRef.current = map

    map.on('load', () => {
      setMapUnavailable(false)

      for (const status of ALL_STATUSES) {
        const iconId = getBusIconId(status)
        if (!map.hasImage(iconId)) {
          map.addImage(iconId, createBusMarkerImage(STATUS_COLORS[status]))
        }
      }

      const initialState = useFleetStore.getState()
      smootherRef.current.sync(initialState.buses, performance.now())

      // 1. Planned routes source + layers (drawn UNDER trail and bus layers)
      if (!map.getSource(ROUTE_SOURCE_ID)) {
        map.addSource(ROUTE_SOURCE_ID, {
          type: 'geojson',
          data: routesToGeoJson(initialState.routes),
        })
      }

      if (!map.getLayer(ROUTE_CASING_LAYER_ID)) {
        map.addLayer({
          id: ROUTE_CASING_LAYER_ID,
          type: 'line',
          source: ROUTE_SOURCE_ID,
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': '#FFFFFF',
            'line-width': 5.5,
            'line-opacity': 0.85,
          },
        })
      }

      if (!map.getLayer(ROUTE_LAYER_ID)) {
        map.addLayer({
          id: ROUTE_LAYER_ID,
          type: 'line',
          source: ROUTE_SOURCE_ID,
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': ['get', 'colour'],
            'line-width': 3.5,
            'line-opacity': 0.55,
          },
        })
      }

      // 2. Selected bus trail source + layer (drawn OVER routes, UNDER buses)
      if (!map.getSource(TRAIL_SOURCE_ID)) {
        map.addSource(TRAIL_SOURCE_ID, {
          type: 'geojson',
          data: trailToGeoJson(undefined, DEFAULT_ROUTE_COLOUR),
        })
      }

      if (!map.getLayer(TRAIL_LAYER_ID)) {
        map.addLayer({
          id: TRAIL_LAYER_ID,
          type: 'line',
          source: TRAIL_SOURCE_ID,
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': ['get', 'colour'],
            'line-width': 4,
            'line-opacity': 0.9,
          },
        })
      }

      // 3. Bus markers source + layer
      if (!map.getSource(BUS_SOURCE_ID)) {
        const animNow = performance.now()
        map.addSource(BUS_SOURCE_ID, {
          type: 'geojson',
          data: busesToGeoJson(
            initialState.buses,
            Date.now(),
            initialState.serverOffsetMs,
            initialState.selectedBusId,
            (id, r) => smootherRef.current.getDisplayPosition(id, r, animNow),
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
      if (!isLoadedRef.current) {
        setMapUnavailable(true)
      }
    })

    return () => {
      isLoadedRef.current = false
      map.remove()
      mapRef.current = null
    }
  }, [])

  // Sync smoother targets whenever new telemetry readings arrive
  useEffect(() => {
    smootherRef.current.sync(buses, performance.now())
  }, [buses])

  // Update routes GeoJSON source in place
  useEffect(() => {
    const map = mapRef.current
    if (!map || !isLoadedRef.current) {
      return
    }
    const source = map.getSource(ROUTE_SOURCE_ID) as GeoJSONSource | undefined
    if (source) {
      source.setData(routesToGeoJson(routes))
    }
  }, [routes])

  // Highlight selected route & dim others without re-adding layers
  useEffect(() => {
    const map = mapRef.current
    if (!map || !isLoadedRef.current) {
      return
    }

    if (selectedRouteId) {
      map.setPaintProperty(ROUTE_LAYER_ID, 'line-width', [
        'case',
        ['==', ['get', 'id'], selectedRouteId],
        5.5,
        2.5,
      ])
      map.setPaintProperty(ROUTE_LAYER_ID, 'line-opacity', [
        'case',
        ['==', ['get', 'id'], selectedRouteId],
        1,
        0.25,
      ])
      map.setPaintProperty(ROUTE_CASING_LAYER_ID, 'line-width', [
        'case',
        ['==', ['get', 'id'], selectedRouteId],
        8,
        4,
      ])
      map.setPaintProperty(ROUTE_CASING_LAYER_ID, 'line-opacity', [
        'case',
        ['==', ['get', 'id'], selectedRouteId],
        0.95,
        0.4,
      ])
    } else {
      map.setPaintProperty(ROUTE_LAYER_ID, 'line-width', 3.5)
      map.setPaintProperty(ROUTE_LAYER_ID, 'line-opacity', 0.55)
      map.setPaintProperty(ROUTE_CASING_LAYER_ID, 'line-width', 5.5)
      map.setPaintProperty(ROUTE_CASING_LAYER_ID, 'line-opacity', 0.85)
    }
  }, [selectedRouteId])

  // Toggle route layer visibility without removing the layer
  useEffect(() => {
    const map = mapRef.current
    if (!map || !isLoadedRef.current) {
      return
    }
    const visibility = showRoutes ? 'visible' : 'none'
    map.setLayoutProperty(ROUTE_LAYER_ID, 'visibility', visibility)
    map.setLayoutProperty(ROUTE_CASING_LAYER_ID, 'visibility', visibility)
  }, [showRoutes])

  // Update selected bus trail in place; clear when selection is cleared
  const selectedTrail = selectedBusId ? trails[selectedBusId] : undefined
  useEffect(() => {
    const map = mapRef.current
    if (!map || !isLoadedRef.current) {
      return
    }
    const source = map.getSource(TRAIL_SOURCE_ID) as GeoJSONSource | undefined
    if (source) {
      source.setData(trailToGeoJson(selectedTrail, selectedRouteColour))
    }
  }, [selectedTrail, selectedRouteColour])

  // Update bus GeoJSON immediately on 1s status ticks or selection changes
  useEffect(() => {
    const map = mapRef.current
    if (!map || !isLoadedRef.current) {
      return
    }
    const source = map.getSource(BUS_SOURCE_ID) as GeoJSONSource | undefined
    if (source) {
      const animNow = performance.now()
      source.setData(
        busesToGeoJson(buses, nowMs, serverOffsetMs, selectedBusId, (id, r) =>
          smootherRef.current.getDisplayPosition(id, r, animNow),
        ),
      )
    }
  }, [buses, nowMs, serverOffsetMs, selectedBusId])

  // 15 fps animation loop for smooth visual movement + follow-bus tracking,
  // paused automatically when the browser tab is hidden.
  useEffect(() => {
    let rafId: number | null = null
    let lastFrameTime = 0

    const renderFrame = (timestamp: number) => {
      if (document.hidden) {
        rafId = null
        return
      }

      if (timestamp - lastFrameTime >= FRAME_INTERVAL_MS) {
        lastFrameTime = timestamp
        const map = mapRef.current
        if (map && isLoadedRef.current) {
          const state = useFleetStore.getState()
          const source = map.getSource(BUS_SOURCE_ID) as
            | GeoJSONSource
            | undefined
          if (source && smootherRef.current.isAnimating(timestamp)) {
            source.setData(
              busesToGeoJson(
                state.buses,
                Date.now(),
                state.serverOffsetMs,
                state.selectedBusId,
                (id, r) =>
                  smootherRef.current.getDisplayPosition(id, r, timestamp),
              ),
            )
          }

          if (state.followBus && state.selectedBusId) {
            const followed = state.buses[state.selectedBusId]
            if (followed) {
              const displayPos = smootherRef.current.getDisplayPosition(
                state.selectedBusId,
                followed,
                timestamp,
              )
              map.jumpTo({
                center: [displayPos.longitude, displayPos.latitude],
              })
            }
          }
        }
      }

      rafId = requestAnimationFrame(renderFrame)
    }

    const startLoop = () => {
      if (rafId === null && !document.hidden) {
        rafId = requestAnimationFrame(renderFrame)
      }
    }

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (rafId !== null) {
          cancelAnimationFrame(rafId)
          rafId = null
        }
      } else {
        startLoop()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    startLoop()

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
      }
    }
  }, [followBus, selectedBusId])

  return (
    <div className="relative h-full w-full">
      <div
        ref={containerRef}
        className="h-full w-full"
        aria-label="Live fleet map"
      />
      {mapUnavailable && (
        <div
          role="status"
          className="pointer-events-none absolute top-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 shadow-sm"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Map unavailable</span>
        </div>
      )}
      <MapLegend
        routes={routes}
        showRoutes={showRoutes}
        onToggleRoutes={setShowRoutes}
      />
    </div>
  )
}
