import { useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated'
import { SafeAreaView } from 'react-native-safe-area-context'
import { BusDetailsSheet } from '../components/BusDetailsSheet'
import { FleetMapView } from '../components/FleetMapView'
import { STATUS_COLORS, useAppTheme } from '../constants/branding'
import { RollingDigits } from '../motion/RollingDigits'
import { useFleetStore } from '../stores/fleetStore'
import { computeBusStatus } from '../utils/status'

export default function MapScreen() {
  const { colors } = useAppTheme()
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [showRoutes, setShowRoutes] = useState(true)

  const buses = useFleetStore((s) => s.buses)
  const busRoutes = useFleetStore((s) => s.busRoutes)
  const busRegistrations = useFleetStore((s) => s.busRegistrations)
  const selectedBusId = useFleetStore((s) => s.selectedBusId)
  const followBus = useFleetStore((s) => s.followBus)
  const connectionStatus = useFleetStore((s) => s.connectionStatus)
  const dataSourceMode = useFleetStore((s) => s.dataSourceMode)
  const mockFleetSize = useFleetStore((s) => s.mockFleetSize)
  const feedStale = useFleetStore((s) => s.feedStale)
  const serverOffsetMs = useFleetStore((s) => s.serverOffsetMs)
  const selectBus = useFleetStore((s) => s.selectBus)
  const setFollowBus = useFleetStore((s) => s.setFollowBus)

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  let total = 0
  let moving = 0
  for (const r of Object.values(buses)) {
    total += 1
    if (computeBusStatus(r, nowMs, serverOffsetMs) === 'moving') {
      moving += 1
    }
  }

  const selectedReading = selectedBusId ? (buses[selectedBusId] ?? null) : null
  const selectedRouteName = selectedBusId
    ? (busRoutes[selectedBusId] ?? 'Unregistered')
    : ''
  const selectedReg = selectedBusId ? busRegistrations[selectedBusId] : undefined

  const connColor =
    connectionStatus === 'connected' || connectionStatus === 'mock'
      ? STATUS_COLORS.moving
      : connectionStatus === 'reconnecting' || connectionStatus === 'connecting'
        ? STATUS_COLORS.stopped
        : STATUS_COLORS.offline

  const activeCountLabel = total > 0 ? total : mockFleetSize
  const feedSubtitle =
    dataSourceMode === 'mock'
      ? `Mock · ${activeCountLabel} buses`
      : feedStale
        ? 'Feed stale (>30s)'
        : `Live · ${connectionStatus}`

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.container, { backgroundColor: colors.bg }]}
    >
      {/* Coordinated header entrance (0–300ms) */}
      <Animated.View
        entering={FadeInDown.duration(300)}
        style={[
          styles.header,
          { backgroundColor: colors.card, borderBottomColor: colors.border },
        ]}
      >
        <View style={styles.brandCol}>
          <Text style={[styles.title, { color: colors.text }]}>
            SJIT Smart Fleet
          </Text>
          <View style={styles.statusLine}>
            <View style={[styles.statusDot, { backgroundColor: connColor }]} />
            <Text style={[styles.subText, { color: colors.muted }]}>
              {feedSubtitle}
            </Text>
          </View>
        </View>

        {/* Fleet counter reveal (80–550ms) */}
        <Animated.View
          entering={FadeIn.delay(80).duration(340)}
          style={[
            styles.kpiPill,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <RollingDigits value={moving} style={{ color: STATUS_COLORS.moving, fontSize: 15 }} />
          <Text style={[styles.kpiSlash, { color: colors.muted }]}>/</Text>
          <RollingDigits value={total} style={{ color: colors.text, fontSize: 15 }} />
          <Text style={[styles.kpiUnit, { color: colors.muted }]}>moving</Text>
        </Animated.View>
      </Animated.View>

      <View style={styles.mapWrap}>
        <FleetMapView
          nowMs={nowMs}
          showRoutes={showRoutes}
          onToggleRoutes={() => setShowRoutes((prev) => !prev)}
        />

        <BusDetailsSheet
          reading={selectedReading}
          routeName={selectedRouteName}
          registration={selectedReg}
          followBus={followBus}
          nowMs={nowMs}
          serverOffsetMs={serverOffsetMs}
          onToggleFollow={setFollowBus}
          onClose={() => selectBus(null)}
        />
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  brandCol: {
    flex: 1,
    paddingRight: 8,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
  },
  statusLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  subText: {
    fontSize: 12,
    fontWeight: '500',
  },
  kpiPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    gap: 3,
  },
  kpiSlash: {
    fontSize: 13,
    fontWeight: '600',
  },
  kpiUnit: {
    fontSize: 11,
    fontWeight: '500',
    marginLeft: 2,
  },
  mapWrap: {
    flex: 1,
  },
})
