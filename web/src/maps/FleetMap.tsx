import {
  AlertTriangle,
  Crosshair,
  Maximize2,
  Minimize2,
  Route,
  ScanSearch,
} from 'lucide-react'
import {
  LngLatBounds,
  Map,
  NavigationControl,
  setWorkerUrl,
  type ErrorEvent,
  type FilterSpecification,
  type GeoJSONSource,
  type MapLayerMouseEvent,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ThemeMode } from '../hooks/useTheme'
import { useFleetStore } from '../stores/fleetStore'
import { computeBusStatus, type BusStatus } from '../utils/status'
import {
  busesToGeoJson,
  createBusMarkerImage,
  routesToGeoJson,
  trailToGeoJson,
} from './busGeoJson'
import {
  BUS_LABEL_LAYER_ID,
  BUS_LAYER_ID,
  BUS_SELECTED_HALO_LAYER_ID,
  BUS_SOURCE_ID,
  DEFAULT_MAP_VIEW,
  DEFAULT_ROUTE_COLOUR,
  getBusIconId,
  MAP_STYLE_URL_DARK,
  MAP_STYLE_URL_LIGHT,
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
  theme: ThemeMode
  showRoutes: boolean
  onToggleRoutes: (show: boolean) => void
  isMapExpanded: boolean
  onToggleMapExpanded: () => void
  fitAllSignal?: number
}

const ALL_STATUSES: BusStatus[] = ['moving', 'stopped', 'stale', 'offline']

function getStyleTextFont(map: Map): string[] | undefined {
  const layers = map.getStyle().layers ?? []
  for (const layer of layers) {
    if (
      layer.type === 'symbol' &&
      layer.layout &&
      'text-font' in layer.layout
    ) {
      const tf = layer.layout['text-font']
      if (Array.isArray(tf) && tf.length > 0 && typeof tf[0] === 'string') {
        return tf as string[]
      }
    }
  }
  return undefined
}

export function FleetMap({
  nowMs,
  theme,
  showRoutes,
  onToggleRoutes,
  isMapExpanded,
  onToggleMapExpanded,
  fitAllSignal = 0,
}: FleetMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<Map | null>(null)
  const isLoadedRef = useRef(false)
  const smootherRef = useRef(new MarkerSmoother())
  const themeRef = useRef<ThemeMode>(theme)
  const showRoutesRef = useRef<boolean>(showRoutes)
  const appliedStyleThemeRef = useRef<ThemeMode>(theme)

  const [mapUnavailable, setMapUnavailable] = useState(false)
  const [mapReady, setMapReady] = useState(false)

  const buses = useFleetStore((state) => state.buses)
  const routes = useFleetStore((state) => state.routes)
  const busRouteIds = useFleetStore((state) => state.busRouteIds)
  const trails = useFleetStore((state) => state.trails)
  const serverOffsetMs = useFleetStore((state) => state.serverOffsetMs)
  const selectedBusId = useFleetStore((state) => state.selectedBusId)
  const followBus = useFleetStore((state) => state.followBus)
  const statusFilter = useFleetStore((state) => state.statusFilter)

  useEffect(() => {
    themeRef.current = theme
  }, [theme])

  useEffect(() => {
    showRoutesRef.current = showRoutes
  }, [showRoutes])

  const selectedRouteId = selectedBusId
    ? (busRouteIds[selectedBusId] ?? null)
    : null
  const selectedRouteColour =
    routes.find((r) => r.id === selectedRouteId)?.colour ?? DEFAULT_ROUTE_COLOUR

  const visibleBuses = Object.values(buses).filter((reading) => {
    if (statusFilter === null) {
      return true
    }
    return computeBusStatus(reading, nowMs, serverOffsetMs) === statusFilter
  })

  // Initialise MapLibre ONCE
  useEffect(() => {
    const container = containerRef.current
    if (!container || mapRef.current) {
      return
    }

    const initialStyle =
      themeRef.current === 'dark' ? MAP_STYLE_URL_DARK : MAP_STYLE_URL_LIGHT
    appliedStyleThemeRef.current = themeRef.current

    let map: Map
    try {
      map = new Map({
        container,
        style: initialStyle,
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

    const ensureSourcesAndLayers = () => {
      setMapUnavailable(false)
      const isDark = themeRef.current === 'dark'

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

      const routeVisibility = showRoutesRef.current ? 'visible' : 'none'
      const activeRouteId = initialState.selectedBusId
        ? (initialState.busRouteIds[initialState.selectedBusId] ?? null)
        : null

      if (!map.getLayer(ROUTE_CASING_LAYER_ID)) {
        map.addLayer({
          id: ROUTE_CASING_LAYER_ID,
          type: 'line',
          source: ROUTE_SOURCE_ID,
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
            visibility: routeVisibility,
          },
          paint: {
            'line-color': isDark ? '#0F172A' : '#FFFFFF',
            'line-width': activeRouteId
              ? ['case', ['==', ['get', 'id'], activeRouteId], 8, 4]
              : 5.5,
            'line-opacity': activeRouteId
              ? ['case', ['==', ['get', 'id'], activeRouteId], 0.95, 0.4]
              : 0.85,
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
            visibility: routeVisibility,
          },
          paint: {
            'line-color': ['get', 'colour'],
            'line-width': activeRouteId
              ? ['case', ['==', ['get', 'id'], activeRouteId], 5.5, 2.5]
              : 3.5,
            'line-opacity': activeRouteId
              ? ['case', ['==', ['get', 'id'], activeRouteId], 1, 0.25]
              : 0.55,
          },
        })
      }

      // 2. Selected bus trail source + layer (drawn OVER routes, UNDER buses)
      const activeTrail = initialState.selectedBusId
        ? initialState.trails[initialState.selectedBusId]
        : undefined
      const activeRouteColour =
        initialState.routes.find((r) => r.id === activeRouteId)?.colour ??
        DEFAULT_ROUTE_COLOUR

      if (!map.getSource(TRAIL_SOURCE_ID)) {
        map.addSource(TRAIL_SOURCE_ID, {
          type: 'geojson',
          data: trailToGeoJson(activeTrail, activeRouteColour),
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

      // 3. Bus markers source + selected outline halo + symbol layer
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

      const initialFilter: FilterSpecification | null =
        initialState.statusFilter
          ? ['==', ['get', 'status'], initialState.statusFilter]
          : null

      if (!map.getLayer(BUS_SELECTED_HALO_LAYER_ID)) {
        map.addLayer({
          id: BUS_SELECTED_HALO_LAYER_ID,
          type: 'circle',
          source: BUS_SOURCE_ID,
          filter: initialFilter
            ? ['all', initialFilter, ['==', ['get', 'selected'], true]]
            : ['==', ['get', 'selected'], true],
          paint: {
            'circle-radius': 20,
            'circle-color': 'rgba(37, 99, 235, 0.18)',
            'circle-stroke-width': 2.5,
            'circle-stroke-color': '#2563EB',
          },
        })
      }

      if (!map.getLayer(BUS_LAYER_ID)) {
        map.addLayer({
          id: BUS_LAYER_ID,
          type: 'symbol',
          source: BUS_SOURCE_ID,
          ...(initialFilter ? { filter: initialFilter } : {}),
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
            'icon-size': [
              'interpolate',
              ['linear'],
              ['zoom'],
              10,
              ['case', ['get', 'selected'], 1.05, 0.56],
              13,
              ['case', ['get', 'selected'], 1.18, 0.78],
              16,
              ['case', ['get', 'selected'], 1.25, 0.95],
            ],
            'icon-rotate': ['get', 'heading_deg'],
            'icon-rotation-alignment': 'map',
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'symbol-sort-key': [
              'case',
              ['get', 'selected'],
              100,
              ['match', ['get', 'status'], 'offline', 40, 'stale', 30, 'stopped', 20, 10],
            ],
          },
        })
      }

      // 4. Bus ID labels (visible at zoom >= 13, or always for selected bus)
      if (!map.getLayer(BUS_LABEL_LAYER_ID)) {
        const styleFont = getStyleTextFont(map)
        map.addLayer({
          id: BUS_LABEL_LAYER_ID,
          type: 'symbol',
          source: BUS_SOURCE_ID,
          ...(initialFilter ? { filter: initialFilter } : {}),
          layout: {
            'text-field': [
              'step',
              ['zoom'],
              ['case', ['get', 'selected'], ['get', 'bus_id'], ''],
              13,
              ['get', 'bus_id'],
            ],
            ...(styleFont ? { 'text-font': styleFont } : {}),
            'text-size': 11,
            'text-offset': [0, 1.4],
            'text-anchor': 'top',
            'text-allow-overlap': false,
            'text-ignore-placement': false,
            'symbol-sort-key': ['case', ['get', 'selected'], 100, 10],
          },
          paint: {
            'text-color': isDark ? '#F1F5F9' : '#14243B',
            'text-halo-color': isDark ? '#0F172A' : '#FFFFFF',
            'text-halo-width': 2,
          },
        })
      }

      isLoadedRef.current = true
      setMapReady(true)
    }

    map.on('style.load', ensureSourcesAndLayers)

    // Turn off follow mode whenever the user manually drags, zooms, or rotates
    const handleUserCameraMove = (event: { originalEvent?: unknown }) => {
      if (event.originalEvent && useFleetStore.getState().followBus) {
        useFleetStore.getState().setFollowBus(false)
      }
    }
    map.on('movestart', handleUserCameraMove)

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

  // Switch OpenFreeMap style when theme changes without recreating the map
  useEffect(() => {
    const map = mapRef.current
    if (!map || appliedStyleThemeRef.current === theme) {
      return
    }
    appliedStyleThemeRef.current = theme
    isLoadedRef.current = false
    map.setStyle(theme === 'dark' ? MAP_STYLE_URL_DARK : MAP_STYLE_URL_LIGHT)
  }, [theme])

  // Resize map smoothly when layout panels collapse/expand
  useEffect(() => {
    const container = containerRef.current
    if (!container || typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(() => {
      mapRef.current?.resize()
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [])

  // Sync smoother targets whenever new telemetry readings arrive
  useEffect(() => {
    smootherRef.current.sync(buses, performance.now())
  }, [buses])

  // Apply status filter to bus, halo, and label layers in place
  useEffect(() => {
    const map = mapRef.current
    if (!map || !isLoadedRef.current) {
      return
    }
    const filterExpr: FilterSpecification | null = statusFilter
      ? ['==', ['get', 'status'], statusFilter]
      : null

    if (map.getLayer(BUS_LAYER_ID)) {
      map.setFilter(BUS_LAYER_ID, filterExpr)
    }
    if (map.getLayer(BUS_LABEL_LAYER_ID)) {
      map.setFilter(BUS_LABEL_LAYER_ID, filterExpr)
    }
    if (map.getLayer(BUS_SELECTED_HALO_LAYER_ID)) {
      map.setFilter(
        BUS_SELECTED_HALO_LAYER_ID,
        filterExpr
          ? ['all', filterExpr, ['==', ['get', 'selected'], true]]
          : ['==', ['get', 'selected'], true],
      )
    }
  }, [statusFilter])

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
    if (!map.getLayer(ROUTE_LAYER_ID) || !map.getLayer(ROUTE_CASING_LAYER_ID)) {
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
    if (!map.getLayer(ROUTE_LAYER_ID) || !map.getLayer(ROUTE_CASING_LAYER_ID)) {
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

  const handleFitAllBuses = useCallback(() => {
    const map = mapRef.current
    if (!map || !isLoadedRef.current) {
      return
    }
    const state = useFleetStore.getState()
    const currentVisible = Object.values(state.buses).filter((reading) => {
      if (state.statusFilter === null) {
        return true
      }
      return (
        computeBusStatus(reading, Date.now(), state.serverOffsetMs) ===
        state.statusFilter
      )
    })

    if (currentVisible.length === 0) {
      return
    }

    if (state.followBus) {
      state.setFollowBus(false)
    }

    const animNow = performance.now()
    const bounds = new LngLatBounds()
    for (const reading of currentVisible) {
      const pos = smootherRef.current.getDisplayPosition(
        reading.bus_id,
        reading,
        animNow,
      )
      bounds.extend([pos.longitude, pos.latitude])
    }

    map.fitBounds(bounds, {
      padding: 56,
      maxZoom: 15,
      duration: 500,
    })
  }, [])

  useEffect(() => {
    if (fitAllSignal > 0) {
      handleFitAllBuses()
    }
  }, [fitAllSignal, handleFitAllBuses])

  return (
    <div className="relative h-full w-full">
      <div
        ref={containerRef}
        className="h-full w-full"
        aria-label="Live fleet map"
      />

      {/* Top-left floating pill: Fit all · Show routes */}
      <div className="pointer-events-auto absolute top-3 left-3 z-10 flex items-center divide-x divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-brand-card/95 text-xs font-medium text-brand-text shadow-sm backdrop-blur-xs dark:divide-slate-700 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100">
        <button
          type="button"
          onClick={handleFitAllBuses}
          disabled={visibleBuses.length === 0}
          title="Fit all buses"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 transition-colors hover:bg-slate-100 disabled:pointer-events-none disabled:opacity-40 dark:hover:bg-slate-800"
        >
          <ScanSearch className="h-3.5 w-3.5 text-brand-primary dark:text-emerald-400" aria-hidden="true" />
          <span>Fit all</span>
        </button>

        <button
          type="button"
          onClick={() => onToggleRoutes(!showRoutes)}
          aria-pressed={showRoutes}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800 ${
            showRoutes
              ? 'text-brand-primary dark:text-emerald-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Route className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{showRoutes ? 'Hide routes' : 'Show routes'}</span>
        </button>

        {followBus && (
          <span className="inline-flex items-center gap-1 bg-brand-accent/10 px-2.5 py-1.5 text-brand-accent dark:bg-blue-500/20 dark:text-blue-300">
            <Crosshair className="h-3 w-3" aria-hidden="true" />
            <span>Following</span>
          </span>
        )}
      </div>

      {/* Top-right expand/fullscreen map control below NavigationControl */}
      <button
        type="button"
        onClick={onToggleMapExpanded}
        aria-pressed={isMapExpanded}
        title={isMapExpanded ? 'Exit expanded map' : 'Expand map'}
        aria-label={isMapExpanded ? 'Exit expanded map' : 'Expand map'}
        className="absolute top-[108px] right-[10px] z-10 flex h-[29px] w-[29px] items-center justify-center rounded bg-white text-brand-text shadow-sm ring-1 ring-black/15 transition-colors hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-100 dark:ring-white/20 dark:hover:bg-slate-800"
      >
        {isMapExpanded ? (
          <Minimize2 className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Maximize2 className="h-4 w-4" aria-hidden="true" />
        )}
      </button>

      {!mapReady && !mapUnavailable && (
        <div
          aria-live="polite"
          className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center bg-slate-100/80 backdrop-blur-[1px] dark:bg-slate-900/80"
        >
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white/95 px-3.5 py-2 text-xs font-medium text-slate-600 shadow-sm dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-300">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-brand-primary dark:bg-emerald-400" />
            <span>Loading map tiles...</span>
          </div>
        </div>
      )}

      {mapUnavailable && (
        <div
          role="status"
          className="pointer-events-none absolute top-14 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 shadow-sm dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Map unavailable — fleet list remains active</span>
        </div>
      )}

      <MapLegend routes={routes} />
    </div>
  )
}
