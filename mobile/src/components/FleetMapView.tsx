import {
  Camera,
  GeoJSONSource,
  Layer,
  Map,
  type CameraRef,
} from '@maplibre/maplibre-react-native'
import { Crosshair, Route as RouteIcon, ScanSearch } from 'lucide-react-native'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { STATUS_COLORS, useAppTheme } from '../constants/branding'
import { useFleetStore } from '../stores/fleetStore'
import { computeBusStatus } from '../utils/status'

const STYLE_LIGHT = 'https://tiles.openfreemap.org/styles/liberty'
const STYLE_DARK = 'https://tiles.openfreemap.org/styles/dark'
const CHENNAI_CENTER: [number, number] = [80.23, 12.93]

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
  const { isDark, colors } = useAppTheme()
  const cameraRef = useRef<CameraRef | null>(null)
  const [mapReady, setMapReady] = useState(false)

  const buses = useFleetStore((s) => s.buses)
  const routes = useFleetStore((s) => s.routes)
  const trails = useFleetStore((s) => s.trails)
  const selectedBusId = useFleetStore((s) => s.selectedBusId)
  const followBus = useFleetStore((s) => s.followBus)
  const statusFilter = useFleetStore((s) => s.statusFilter)
  const serverOffsetMs = useFleetStore((s) => s.serverOffsetMs)
  const selectBus = useFleetStore((s) => s.selectBus)
  const setFollowBus = useFleetStore((s) => s.setFollowBus)

  const visibleBuses = useMemo(() => {
    return Object.values(buses).filter((reading) => {
      if (!statusFilter) return true
      return computeBusStatus(reading, nowMs, serverOffsetMs) === statusFilter
    })
  }, [buses, statusFilter, nowMs, serverOffsetMs])

  const busesGeoJson = useMemo(() => {
    return {
      type: 'FeatureCollection' as const,
      features: visibleBuses.map((b) => {
        const status = computeBusStatus(b, nowMs, serverOffsetMs)
        const selected = b.bus_id === selectedBusId
        return {
          type: 'Feature' as const,
          id: b.bus_id,
          geometry: {
            type: 'Point' as const,
            coordinates: [b.longitude, b.latitude],
          },
          properties: {
            bus_id: b.bus_id,
            status,
            selected,
            color: STATUS_COLORS[status],
            sortKey: selected ? 100 : status === 'offline' ? 40 : status === 'stale' ? 30 : 10,
          },
        }
      }),
    }
  }, [visibleBuses, nowMs, serverOffsetMs, selectedBusId])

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

  // Follow mode: keep camera centered ONLY while followBus is enabled
  useEffect(() => {
    if (!followBus || !selectedBusId) return
    const bus = buses[selectedBusId]
    if (!bus) return
    cameraRef.current?.flyTo({
      center: [bus.longitude, bus.latitude],
      duration: 450,
    })
  }, [followBus, selectedBusId, buses])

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
      cameraRef.current?.fitBounds(
        [minLon, minLat, maxLon, maxLat],
        {
          padding: { top: 80, right: 40, bottom: 120, left: 40 },
          duration: 500,
        },
      )
    }
  }

  return (
    <View style={styles.container}>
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
              'circle-radius': 17,
              'circle-color': 'rgba(37, 99, 235, 0.22)',
              'circle-stroke-width': 2.5,
              'circle-stroke-color': '#2563EB',
            }}
          />
          <Layer
            id="bus-circles"
            type="circle"
            layout={{
              'circle-sort-key': ['get', 'sortKey'],
            }}
            paint={{
              'circle-radius': [
                'interpolate',
                ['linear'],
                ['zoom'],
                10,
                ['case', ['get', 'selected'], 9, 5],
                14,
                ['case', ['get', 'selected'], 11, 8],
              ],
              'circle-color': ['get', 'color'],
              'circle-stroke-width': ['case', ['get', 'selected'], 2.5, 1.5],
              'circle-stroke-color': '#FFFFFF',
            }}
          />
        </GeoJSONSource>
      </Map>

      {!mapReady && (
        <View
          pointerEvents="none"
          style={[styles.loadingPill, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <Text style={[styles.loadingText, { color: colors.muted }]}>
            Loading map tiles…
          </Text>
        </View>
      )}

      {/* Floating top-right map controls */}
      <View style={styles.controlsCol}>
        <Pressable
          onPress={handleFitAll}
          style={[
            styles.ctrlBtn,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
          accessibilityLabel="Fit all buses"
        >
          <ScanSearch size={18} color={colors.primary} />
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
            accessibilityLabel={showRoutes ? 'Hide routes' : 'Show routes'}
          >
            <RouteIcon size={18} color={showRoutes ? '#FFFFFF' : colors.muted} />
          </Pressable>
        )}

        {followBus && (
          <View
            style={[
              styles.ctrlBtn,
              { backgroundColor: colors.accent, borderColor: colors.accent },
            ]}
          >
            <Crosshair size={18} color="#FFFFFF" />
          </View>
        )}
      </View>
    </View>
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
  controlsCol: {
    position: 'absolute',
    top: 12,
    right: 12,
    gap: 8,
  },
  ctrlBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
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
