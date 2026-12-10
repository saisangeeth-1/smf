import { useRouter } from 'expo-router'
import { Search, X } from 'lucide-react-native'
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
  speedKmh: number
  lastSeen: string
  isSelected: boolean
  onPress: (busId: string) => void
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
      style={[
        styles.row,
        {
          backgroundColor: isSelected ? `${colors.accent}18` : colors.card,
          borderColor: isSelected ? colors.accent : colors.border,
        },
      ]}
    >
      <View style={styles.rowLeft}>
        <View style={styles.rowTitleLine}>
          <View style={[styles.dot, { backgroundColor: statusColor }]} />
          <Text style={[styles.busId, { color: colors.text }]}>{busId}</Text>
          <Text style={[styles.statusTag, { color: statusColor }]}>
            {STATUS_LABELS[status]}
          </Text>
        </View>
        <Text style={[styles.routeText, { color: colors.muted }]} numberOfLines={1}>
          {routeName}
          {registration ? ` · ${registration}` : ''}
        </Text>
      </View>

      <View style={styles.rowRight}>
        <Text style={[styles.speedText, { color: colors.text }]}>
          {speedKmh.toFixed(1)} km/h
        </Text>
        <Text style={[styles.ageText, { color: colors.muted }]}>{lastSeen}</Text>
      </View>
    </Pressable>
  )
})

const FILTER_CARDS: { key: 'total' | BusStatus; label: string }[] = [
  { key: 'total', label: 'Total' },
  { key: 'moving', label: 'Moving' },
  { key: 'stopped', label: 'Stopped' },
  { key: 'stale', label: 'Stale GPS' },
  { key: 'offline', label: 'Offline' },
]

export default function FleetScreen() {
  const { colors } = useAppTheme()
  const router = useRouter()
  const [query, setQuery] = useState('')
  const [nowMs, setNowMs] = useState(() => Date.now())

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

  const counts = useMemo(() => {
    const c: Record<'total' | BusStatus, number> = {
      total: 0,
      moving: 0,
      stopped: 0,
      stale: 0,
      offline: 0,
    }
    for (const r of Object.values(buses)) {
      c.total += 1
      c[computeBusStatus(r, nowMs, serverOffsetMs)] += 1
    }
    return c
  }, [buses, nowMs, serverOffsetMs])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return Object.values(buses)
      .sort((a, b) => a.bus_id.localeCompare(b.bus_id))
      .filter((r) => {
        if (
          statusFilter &&
          computeBusStatus(r, nowMs, serverOffsetMs) !== statusFilter
        ) {
          return false
        }
        if (!q) return true
        const route = (busRoutes[r.bus_id] ?? 'Unregistered').toLowerCase()
        const reg = (busRegistrations[r.bus_id] ?? '').toLowerCase()
        return (
          r.bus_id.toLowerCase().includes(q) ||
          route.includes(q) ||
          (reg.length > 0 && reg.includes(q))
        )
      })
  }, [buses, busRoutes, busRegistrations, statusFilter, query, nowMs, serverOffsetMs])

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

        {/* Staggered KPI filter cards */}
        <View style={styles.kpiRow}>
          {FILTER_CARDS.map((card, idx) => {
            const active =
              card.key === 'total'
                ? statusFilter === null
                : statusFilter === card.key
            const accent =
              card.key === 'total' ? colors.primary : STATUS_COLORS[card.key]
            return (
              <Animated.View
                key={card.key}
                entering={FadeInDown.delay(idx * 45).duration(280)}
                style={styles.kpiCardWrap}
              >
                <Pressable
                  onPress={() =>
                    setStatusFilter(
                      card.key === 'total'
                        ? null
                        : statusFilter === card.key
                          ? null
                          : card.key,
                    )
                  }
                  style={[
                    styles.kpiCard,
                    {
                      backgroundColor: active ? `${accent}18` : colors.card,
                      borderColor: active ? accent : colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.kpiLabel, { color: colors.muted }]} numberOfLines={1}>
                    {card.label}
                  </Text>
                  <RollingDigits value={counts[card.key]} style={{ color: accent }} />
                </Pressable>
              </Animated.View>
            )
          })}
        </View>

        {/* Search input */}
        <View
          style={[
            styles.searchBox,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Search size={16} color={colors.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search bus ID, route, registration…"
            placeholderTextColor={colors.muted}
            style={[styles.searchInput, { color: colors.text }]}
          />
          {query.length > 0 && (
            <Pressable onPress={() => setQuery('')} hitSlop={8}>
              <X size={16} color={colors.muted} />
            </Pressable>
          )}
        </View>

        <Text style={[styles.countHint, { color: colors.muted }]}>
          Showing {filtered.length} of {counts.total} buses
        </Text>
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.bus_id}
        contentContainerStyle={styles.listContent}
        initialNumToRender={14}
        maxToRenderPerBatch={14}
        windowSize={7}
        removeClippedSubviews
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={[styles.emptyText, { color: colors.muted }]}>
              {counts.total === 0 ? 'Waiting for fleet telemetry…' : 'No matching buses'}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <BusRow
            busId={item.bus_id}
            routeName={busRoutes[item.bus_id] ?? 'Unregistered'}
            registration={busRegistrations[item.bus_id]}
            status={computeBusStatus(item, nowMs, serverOffsetMs)}
            speedKmh={item.speed_kmh}
            lastSeen={formatRelativeAge(item.received_at, nowMs, serverOffsetMs)}
            isSelected={item.bus_id === selectedBusId}
            onPress={handleSelectBus}
          />
        )}
      />
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerPad: {
    paddingHorizontal: 14,
    paddingTop: 10,
  },
  screenTitle: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 10,
  },
  kpiRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  kpiCardWrap: {
    width: '31%',
    flexGrow: 1,
  },
  kpiCard: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 2,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 42,
    gap: 8,
    marginTop: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
  },
  countHint: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 8,
    marginBottom: 6,
  },
  listContent: {
    paddingHorizontal: 14,
    paddingBottom: 20,
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  rowLeft: {
    flex: 1,
    marginRight: 10,
  },
  rowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  busId: {
    fontSize: 15,
    fontWeight: '700',
  },
  statusTag: {
    fontSize: 11,
    fontWeight: '600',
  },
  routeText: {
    fontSize: 12,
    marginTop: 3,
    paddingLeft: 16,
  },
  rowRight: {
    alignItems: 'flex-end',
  },
  speedText: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  ageText: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  emptyBox: {
    padding: 36,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 14,
  },
})
