import {
  Camera,
  GeoJSONSource,
  Images,
  Layer,
  Map,
  type CameraRef,
} from '@maplibre/maplibre-react-native'
import { Crosshair, Route as RouteIcon, ScanSearch } from 'lucide-react-native'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, {
  FadeIn,
  useReducedMotion,
} from 'react-native-reanimated'
import { useAppTheme } from '../constants/branding'
import {
  stepMarkerSmoother,
  type MarkerAnimationState,
} from '../maps/markerSmoother'
import { useFleetStore } from '../stores/fleetStore'
import { computeBusStatus } from '../utils/status'

const STYLE_LIGHT = 'https://tiles.openfreemap.org/styles/liberty'
const STYLE_DARK = 'https://tiles.openfreemap.org/styles/dark'
const CHENNAI_CENTER: [number, number] = [80.23, 12.93]

const MARKER_IMAGES = {
  'bus-moving': require('../../assets/images/bus-moving.png'),
  'bus-stopped': require('../../assets/images/bus-stopped.png'),
  'bus-stale': require('../../assets/images/bus-stale.png'),
  'bus-offline': require('../../assets/images/bus-offline.png'),
}

interface FleetMapViewProps {
  nowMs: number
  showRoutes: boolean
  onToggleRoutes: () => void
}

export function FleetMapView({
  nowMs,
  showRoutes,
  onToggleRoutes,
}: FleetMapViewProps) {
  const { colors, isDark } = useAppTheme()
  const reducedMotion = Boolean(useReducedMotion())
  const cameraRef = useRef<CameraRef | null>(null)
  const animStatesRef = useRef<globalThis.Map<string, MarkerAnimationState>>(
    new globalThis.Map(),
  )
  const [mapReady, setMapReady] = useState(false)
  const [smoothedPositions, setSmoothedPositions] = useState<
    globalThis.Map<string, { lon: number; lat: number; heading: number }>
  >(() => new globalThis.Map())

  const buses = useFleetStore((s) => s.buses)
  const routes = useFleetStore((s) => s.routes)
  const trails = useFleetStore((s) => s.trails)
  const selectedBusId = useFleetStore((s) => s.selectedBusId)
  const followBus = useFleetStore((s) => s.followBus)
  const statusFilter = useFleetStore((s) => s.statusFilter)
  const dataSourceMode = useFleetStore((s) => s.dataSourceMode)
  const serverOffsetMs = useFleetStore((s) => s.serverOffsetMs)
  const selectBus = useFleetStore((s) => s.selectBus)
  const setFollowBus = useFleetStore((s) => s.setFollowBus)

  const visibleBuses = useMemo(() => {
    return Object.values(buses).filter((reading) => {
      if (!statusFilter) return true
      return computeBusStatus(reading, nowMs, serverOffsetMs) === statusFilter
    })
  }, [buses, statusFilter, nowMs, serverOffsetMs])

  // ~15 fps visual marker smoothing loop without recreating MapLibre instance
  useEffect(() => {
    const updateSmoothed = (tsNow: number) => {
      const next = stepMarkerSmoother(
        animStatesRef.current,
        visibleBuses.map((b) => ({
          bus_id: b.bus_id,
          longitude: b.longitude,
          latitude: b.latitude,
          heading_deg: b.heading_deg,
          fix_time: b.fix_time,
          status: computeBusStatus(b, nowMs, serverOffsetMs),
        })),
        tsNow,
        reducedMotion,
      )
      setSmoothedPositions(next)
    }

    updateSmoothed(Date.now())
    if (reducedMotion) return

    let rafId = 0
    let lastTick = 0
    const loop = (ts: number) => {
      if (ts - lastTick >= 66) {
        lastTick = ts
        updateSmoothed(Date.now())
      }
      rafId = requestAnimationFrame(loop)
    }
    rafId = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(rafId)
  }, [visibleBuses, nowMs, serverOffsetMs, reducedMotion])

  const busesGeoJson = useMemo(() => {
    return {
      type: 'FeatureCollection' as const,
      features: visibleBuses.map((b) => {
        const status = computeBusStatus(b, nowMs, serverOffsetMs)
        const selected = b.bus_id === selectedBusId
        const pos = smoothedPositions.get(b.bus_id) ?? {
          lon: b.longitude,
          lat: b.latitude,
          heading: b.heading_deg,
        }
        return {
          type: 'Feature' as const,
          id: b.bus_id,
          geometry: {
            type: 'Point' as const,
            coordinates: [pos.lon, pos.lat],
          },
          properties: {
            bus_id: b.bus_id,
            status,
            selected,
            heading_deg: pos.heading,
            sortKey: selected
              ? 100
              : status === 'offline'
                ? 40
                : status === 'stale'
                  ? 30
                  : 10,
          },
        }
      }),
    }
  }, [visibleBuses, nowMs, serverOffsetMs, selectedBusId, smoothedPositions])

  const routesGeoJson = useMemo(() => {
    return {
      type: 'FeatureCollection' as const,
      features: routes.map((r) => ({
        type: 'Feature' as const,
        id: r.id,
        geometry: r.geometry,
        properties: {
          colour: r.colour ?? '#2563EB',
        },
      })),
    }
  }, [routes])

  const trailGeoJson = useMemo(() => {
    const coords = selectedBusId ? (trails[selectedBusId] ?? []) : []
    return {
      type: 'FeatureCollection' as const,
      features:
        coords.length >= 2
          ? [
              {
                type: 'Feature' as const,
                geometry: {
                  type: 'LineString' as const,
                  coordinates: coords,
                },
                properties: {},
              },
            ]
          : [],
    }
  }, [selectedBusId, trails])

  const followedBus = followBus && selectedBusId ? buses[selectedBusId] : undefined
  const followLongitude = followedBus?.longitude
  const followLatitude = followedBus?.latitude
  // Other vehicles and repeated fixes must not restart a follow animation.
  useEffect(() => {
    if (!mapReady || followLongitude === undefined || followLatitude === undefined) return
    cameraRef.current?.flyTo({
      center: [followLongitude, followLatitude],
      duration: reducedMotion ? 0 : 450,
    })
  }, [mapReady, selectedBusId, followLongitude, followLatitude, reducedMotion])

  // Selection focus when tapped from Fleet or Alerts
  useEffect(() => {
    if (!selectedBusId || followBus) return
    const bus = buses[selectedBusId]
    if (!bus) return
    cameraRef.current?.flyTo({
      center: [bus.longitude, bus.latitude],
      duration: 500,
    })
    // Intentionally only pan on selectedBusId change, not every telemetry tick
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBusId])

  const handleFitAll = () => {
    if (visibleBuses.length === 0) return
    let minLon = Infinity
    let maxLon = -Infinity
    let minLat = Infinity
    let maxLat = -Infinity
    for (const b of visibleBuses) {
      if (b.longitude < minLon) minLon = b.longitude
      if (b.longitude > maxLon) maxLon = b.longitude
      if (b.latitude < minLat) minLat = b.latitude
      if (b.latitude > maxLat) maxLat = b.latitude
    }
    if (Number.isFinite(minLon)) {
      setFollowBus(false)
      cameraRef.current?.fitBounds([minLon, minLat, maxLon, maxLat], {
        padding: { top: 84, right: 44, bottom: 130, left: 44 },
        duration: 500,
      })
    }
  }

  return (
    <Animated.View entering={FadeIn.delay(120).duration(420)} style={styles.container}>
      <Map
        style={styles.map}
        mapStyle={isDark ? STYLE_DARK : STYLE_LIGHT}
        onDidFinishLoadingMap={() => setMapReady(true)}
        onRegionWillChange={(e) => {
          if (e.nativeEvent?.userInteraction && followBus) {
            setFollowBus(false)
          }
        }}
      >
        <Camera
          ref={cameraRef}
          initialViewState={{ center: CHENNAI_CENTER, zoom: 11.2 }}
        />

        <Images images={MARKER_IMAGES} />

        {showRoutes && routes.length > 0 && (
          <GeoJSONSource id="routes-src" data={routesGeoJson}>
            <Layer
              id="routes-line"
              type="line"
              paint={{
                'line-color': ['get', 'colour'],
                'line-width': 3,
                'line-opacity': 0.72,
              }}
            />
          </GeoJSONSource>
        )}

        <GeoJSONSource id="trail-src" data={trailGeoJson}>
          <Layer
            id="trail-line"
            type="line"
            paint={{
              'line-color': '#2563EB',
              'line-width': 3,
              'line-dasharray': [2, 1.5],
              'line-opacity': 0.85,
            }}
          />
        </GeoJSONSource>

        <GeoJSONSource
          id="buses-src"
          data={busesGeoJson}
          onPress={(e) => {
            const busId = e.nativeEvent?.features?.[0]?.properties?.bus_id
            if (typeof busId === 'string') {
              selectBus(busId)
            }
          }}
        >
          <Layer
            id="bus-selected-halo"
            type="circle"
            filter={['==', ['get', 'selected'], true]}
            paint={{
              'circle-radius': 20,
              'circle-color': 'rgba(37, 99, 235, 0.24)',
              'circle-stroke-width': 2.5,
              'circle-stroke-color': '#2563EB',
            }}
          />
          <Layer
            id="bus-symbols"
            type="symbol"
            layout={{
              'icon-image': [
                'match',
                ['get', 'status'],
                'moving',
                'bus-moving',
                'stopped',
                'bus-stopped',
                'stale',
                'bus-stale',
                'bus-offline',
              ],
              'icon-size': [
                'interpolate',
                ['linear'],
                ['zoom'],
                10,
                ['case', ['get', 'selected'], 0.56, 0.34],
                13,
                ['case', ['get', 'selected'], 0.68, 0.46],
                16,
                ['case', ['get', 'selected'], 0.78, 0.56],
              ],
              'icon-rotate': ['get', 'heading_deg'],
              'icon-rotation-alignment': 'map',
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
              'symbol-sort-key': ['get', 'sortKey'],
            }}
            paint={{
              'icon-opacity': mapReady ? 1 : 0,
            }}
          />
        </GeoJSONSource>
      </Map>

      {!mapReady && (
        <View
          pointerEvents="none"
          style={[
            styles.loadingPill,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.loadingText, { color: colors.muted }]}>
            Loading map tiles…
          </Text>
        </View>
      )}

      {/* Demo route disclosure badge in mock mode */}
      {dataSourceMode === 'mock' && showRoutes && routes.length > 0 && !selectedBusId && (
        <View
          pointerEvents="none"
          style={[
            styles.demoRoutePill,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.demoRouteText, { color: colors.muted }]}>
            Demo routes (straight-line)
          </Text>
        </View>
      )}

      {/* Floating top-right map controls (>= 48dp touch targets) */}
      <Animated.View
        entering={FadeIn.delay(220).duration(360)}
        style={styles.controlsCol}
      >
        <Pressable
          onPress={handleFitAll}
          style={[
            styles.ctrlBtn,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Fit all buses"
        >
          <ScanSearch size={20} color={colors.primary} />
        </Pressable>

        {routes.length > 0 && (
          <Pressable
            onPress={onToggleRoutes}
            style={[
              styles.ctrlBtn,
              {
                backgroundColor: showRoutes ? colors.primary : colors.card,
                borderColor: showRoutes ? colors.primary : colors.border,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel={showRoutes ? 'Hide demo routes' : 'Show demo routes'}
          >
            <RouteIcon size={20} color={showRoutes ? '#FFFFFF' : colors.muted} />
          </Pressable>
        )}

        {followBus && (
          <Pressable
            onPress={() => setFollowBus(false)}
            style={[
              styles.ctrlBtn,
              { backgroundColor: colors.accent, borderColor: colors.accent },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Stop following bus"
          >
            <Crosshair size={20} color="#FFFFFF" />
          </Pressable>
        )}
      </Animated.View>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  map: {
    flex: 1,
  },
  loadingPill: {
    position: 'absolute',
    top: 14,
    alignSelf: 'center',
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 6,
    elevation: 4,
  },
  loadingText: {
    fontSize: 12,
    fontWeight: '500',
  },
  demoRoutePill: {
    position: 'absolute',
    bottom: 44,
    left: 12,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    opacity: 0.92,
  },
  demoRouteText: {
    fontSize: 11,
    fontWeight: '500',
  },
  controlsCol: {
    position: 'absolute',
    top: 12,
    right: 12,
    gap: 10,
  },
  ctrlBtn: {
    width: 48,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.16,
    shadowRadius: 3,
  },
})
