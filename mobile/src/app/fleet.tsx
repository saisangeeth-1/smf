import { useRouter } from 'expo-router'
import {
  AlertTriangle,
  CircleDot,
  Layers,
  PauseCircle,
  Search,
  WifiOff,
  X,
} from 'lucide-react-native'
import { memo, useEffect, useMemo, useState } from 'react'
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { SafeAreaView } from 'react-native-safe-area-context'
import { STATUS_COLORS, STATUS_LABELS, useAppTheme } from '../constants/branding'
import { RollingDigits } from '../motion/RollingDigits'
import { useFleetStore } from '../stores/fleetStore'
import { formatRelativeAge } from '../utils/format'
import { computeBusStatus, type BusStatus } from '../utils/status'

interface BusRowProps {
  busId: string
  routeName: string
  registration?: string
  status: BusStatus
  speedKmh?: number
  lastSeen: string
  isSelected: boolean
  onPress: (busId: string) => void
}

function formatSpeed(speed: number): string {
  return speed.toFixed(1) + ' km/h'
}

const BusRow = memo(function BusRow({
  busId,
  routeName,
  registration,
  status,
  speedKmh,
  lastSeen,
  isSelected,
  onPress,
}: BusRowProps) {
  const { colors } = useAppTheme()
  const statusColor = STATUS_COLORS[status]

  return (
    <Pressable
      onPress={() => onPress(busId)}
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: isSelected ? `${colors.accent}18` : colors.card,
          borderColor: isSelected ? colors.accent : colors.border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <View style={styles.rowLeft}>
        <View style={styles.rowTitleLine}>
          <View style={[styles.dot, { backgroundColor: statusColor }]} />
          <Text style={[styles.busId, { color: colors.text }]}>{busId}</Text>
          <View
            style={[
              styles.rowStatusPill,
              { backgroundColor: `${statusColor}18` },
            ]}
          >
            <Text style={[styles.statusTag, { color: statusColor }]}>
              {STATUS_LABELS[status]}
            </Text>
          </View>
        </View>
        <Text style={[styles.routeText, { color: colors.muted }]} numberOfLines={1}>
          {routeName}
          {registration ? ` · ${registration}` : ''}
        </Text>
      </View>

      <View style={styles.rowRight}>
        <Text style={[styles.speedText, { color: colors.text }]}>
          {speedKmh === undefined ? '—' : formatSpeed(speedKmh)}
        </Text>
        <Text style={[styles.ageText, { color: colors.muted }]}>{lastSeen}</Text>
      </View>
    </Pressable>
  )
})

const STATUS_CARDS: {
  key: BusStatus
  label: string
  Icon: typeof CircleDot
}[] = [
  { key: 'moving', label: 'Moving', Icon: CircleDot },
  { key: 'stopped', label: 'Stopped', Icon: PauseCircle },
  { key: 'stale', label: 'Stale GPS', Icon: AlertTriangle },
  { key: 'offline', label: 'Offline', Icon: WifiOff },
]

export default function FleetScreen() {
  const { colors } = useAppTheme()
  const router = useRouter()
  const [query, setQuery] = useState('')
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [searchFocused, setSearchFocused] = useState(false)

  const buses = useFleetStore((s) => s.buses)
  const busRoutes = useFleetStore((s) => s.busRoutes)
  const busRegistrations = useFleetStore((s) => s.busRegistrations)
  const selectedBusId = useFleetStore((s) => s.selectedBusId)
  const statusFilter = useFleetStore((s) => s.statusFilter)
  const serverOffsetMs = useFleetStore((s) => s.serverOffsetMs)
  const selectBus = useFleetStore((s) => s.selectBus)
  const setStatusFilter = useFleetStore((s) => s.setStatusFilter)

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  const fleetIds = useMemo(
    () => [...new Set([...Object.keys(busRoutes), ...Object.keys(buses)])].sort(),
    [busRoutes, buses],
  )

  const counts = useMemo(() => {
    const c: Record<'total' | BusStatus, number> = {
      total: 0,
      moving: 0,
      stopped: 0,
      stale: 0,
      offline: 0,
    }
    for (const id of fleetIds) {
      c.total += 1
      c[computeBusStatus(buses[id], nowMs, serverOffsetMs)] += 1
    }
    return c
  }, [buses, fleetIds, nowMs, serverOffsetMs])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return fleetIds.filter((id) => {
        if (
          statusFilter &&
          computeBusStatus(buses[id], nowMs, serverOffsetMs) !== statusFilter
        ) {
          return false
        }
        if (!q) return true
        const route = (busRoutes[id] ?? 'Unregistered').toLowerCase()
        const reg = (busRegistrations[id] ?? '').toLowerCase()
        return (
          id.toLowerCase().includes(q) ||
          route.includes(q) ||
          (reg.length > 0 && reg.includes(q))
        )
      })
  }, [buses, fleetIds, busRoutes, busRegistrations, statusFilter, query, nowMs, serverOffsetMs])

  const handleSelectBus = (busId: string) => {
    selectBus(busId)
    router.navigate('/')
  }

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.container, { backgroundColor: colors.bg }]}
    >
      <View style={styles.headerPad}>
        <Text style={[styles.screenTitle, { color: colors.text }]}>
          Fleet Directory
        </Text>

        {/* Emphasized Total Fleet KPI banner + symmetric 2x2 status grid */}
        <Animated.View entering={FadeInDown.duration(260)}>
          <Pressable
            onPress={() => setStatusFilter(null)}
            accessibilityRole="button"
            accessibilityState={{ selected: statusFilter === null }}
            style={[
              styles.totalBanner,
              {
                backgroundColor:
                  statusFilter === null ? `${colors.primary}16` : colors.card,
                borderColor:
                  statusFilter === null ? colors.primary : colors.border,
              },
            ]}
          >
            <View style={styles.totalLeft}>
              <Layers size={18} color={colors.primary} />
              <Text style={[styles.totalLabel, { color: colors.text }]}>
                Total Fleet
              </Text>
            </View>
            <RollingDigits value={counts.total} style={{ color: colors.primary }} />
          </Pressable>
        </Animated.View>

        <View style={styles.kpiGrid}>
          {STATUS_CARDS.map(({ key, label, Icon }, idx) => {
            const active = statusFilter === key
            const accent = STATUS_COLORS[key]
            return (
              <Animated.View
                key={key}
                entering={FadeInDown.delay(50 + idx * 40).duration(260)}
                style={styles.kpiCardWrap}
              >
                <Pressable
                  onPress={() => setStatusFilter(active ? null : key)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.kpiCard,
                    {
                      backgroundColor: active ? `${accent}18` : colors.card,
                      borderColor: active ? accent : colors.border,
                    },
                  ]}
                >
                  <View style={styles.kpiCardTop}>
                    <Text style={[styles.kpiLabel, { color: colors.muted }]}>
                      {label}
                    </Text>
                    <Icon size={14} color={accent} />
                  </View>
                  <RollingDigits value={counts[key]} style={{ color: accent }} />
                </Pressable>
              </Animated.View>
            )
          })}
        </View>

        {/* Search input with focus ring & >=48dp touch height */}
        <View
          style={[
            styles.searchBox,
            {
              backgroundColor: colors.card,
              borderColor: searchFocused ? colors.accent : colors.border,
            },
          ]}
        >
          <Search size={17} color={searchFocused ? colors.accent : colors.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            placeholder="Search bus ID, route, registration…"
            placeholderTextColor={colors.muted}
            style={[styles.searchInput, { color: colors.text }]}
          />
          {query.length > 0 && (
            <Pressable
              onPress={() => setQuery('')}
              hitSlop={12}
              accessibilityLabel="Clear search"
            >
              <X size={17} color={colors.muted} />
            </Pressable>
          )}
        </View>

        <Text style={[styles.countHint, { color: colors.muted }]}>
          Showing {filtered.length} of {counts.total} buses
        </Text>
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(id) => id}
        contentContainerStyle={styles.listContent}
        initialNumToRender={14}
        maxToRenderPerBatch={14}
        windowSize={7}
        removeClippedSubviews
        ListEmptyComponent={
          counts.total === 0 ? (
            <View style={styles.skeletonWrap}>
              {[0, 1, 2, 3].map((idx) => (
                <View
                  key={idx}
                  style={[
                    styles.skeletonRow,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                />
              ))}
              <Text style={[styles.emptyText, { color: colors.muted }]}>
                Waiting for fleet telemetry…
              </Text>
            </View>
          ) : (
            <View style={styles.emptyBox}>
              <Text style={[styles.emptyText, { color: colors.muted }]}>
                No matching buses
              </Text>
            </View>
          )
        }
        renderItem={({ item: id }) => {
          const reading = buses[id]
          return (
            <BusRow
              busId={id}
              routeName={busRoutes[id] ?? 'Unregistered'}
              registration={busRegistrations[id]}
              status={computeBusStatus(reading, nowMs, serverOffsetMs)}
              speedKmh={reading?.speed_kmh}
              lastSeen={reading
                ? formatRelativeAge(reading.received_at, nowMs, serverOffsetMs)
                : 'No position yet'}
              isSelected={id === selectedBusId}
              onPress={handleSelectBus}
            />
          )
        }}
      />
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerPad: { paddingHorizontal: 14, paddingTop: 10 },
  screenTitle: { fontSize: 20, fontWeight: '700', marginBottom: 10 },
  totalBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    minHeight: 48,
    marginBottom: 8,
  },
  totalLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  totalLabel: { fontSize: 14, fontWeight: '700' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiCardWrap: { width: '48%', flexGrow: 1 },
  kpiCard: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 54,
  },
  kpiCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  kpiLabel: { fontSize: 11, fontWeight: '600' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 48,
    gap: 8,
    marginTop: 10,
  },
  searchInput: { flex: 1, fontSize: 14 },
  countHint: { fontSize: 12, fontWeight: '500', marginTop: 8, marginBottom: 6 },
  listContent: { paddingHorizontal: 14, paddingBottom: 20, gap: 8 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    minHeight: 58,
  },
  rowLeft: { flex: 1, marginRight: 10 },
  rowTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  busId: { fontSize: 15, fontWeight: '700' },
  rowStatusPill: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  statusTag: { fontSize: 11, fontWeight: '600' },
  routeText: { fontSize: 12, marginTop: 3, paddingLeft: 16 },
  rowRight: { alignItems: 'flex-end' },
  speedText: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  ageText: { fontSize: 11, fontVariant: ['tabular-nums'], marginTop: 2 },
  skeletonWrap: { gap: 8, paddingTop: 4, alignItems: 'center' },
  skeletonRow: {
    width: '100%',
    height: 58,
    borderRadius: 12,
    borderWidth: 1,
    opacity: 0.55,
  },
  emptyBox: { padding: 36, alignItems: 'center' },
  emptyText: { fontSize: 14, marginTop: 8 },
})
