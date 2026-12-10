import { useEffect, useState } from 'react'
import { useRouter } from 'expo-router'
import { AlertTriangle, CheckCircle2, WifiOff } from 'lucide-react-native'
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, { FadeInRight, FadeOutLeft } from 'react-native-reanimated'
import { SafeAreaView } from 'react-native-safe-area-context'
import { STATUS_COLORS, useAppTheme } from '../constants/branding'
import { useFleetStore } from '../stores/fleetStore'
import { formatRelativeAge } from '../utils/format'

export default function AlertsScreen() {
  const { colors } = useAppTheme()
  const router = useRouter()
  const alerts = useFleetStore((s) => s.alerts)
  const serverOffsetMs = useFleetStore((s) => s.serverOffsetMs)
  const markAlertRead = useFleetStore((s) => s.markAlertRead)
  const markAllAlertsRead = useFleetStore((s) => s.markAllAlertsRead)
  const clearAlerts = useFleetStore((s) => s.clearAlerts)
  const selectBus = useFleetStore((s) => s.selectBus)

  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 5000)
    return () => clearInterval(id)
  }, [])
  const unreadCount = alerts.reduce((acc, a) => (a.read ? acc : acc + 1), 0)

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.container, { backgroundColor: colors.bg }]}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>
          Alerts {unreadCount > 0 ? `(${unreadCount})` : ''}
        </Text>
        <View style={styles.headerActions}>
          <Pressable
            onPress={markAllAlertsRead}
            disabled={unreadCount === 0}
            accessibilityRole="button"
            accessibilityState={{ disabled: unreadCount === 0 }}
            style={[styles.actionLink, unreadCount === 0 && styles.disabledAction]}
          >
            <Text
              style={[
                styles.linkText,
                { color: unreadCount === 0 ? colors.muted : colors.accent },
              ]}
            >
              Mark read
            </Text>
          </Pressable>
          <Pressable
            onPress={clearAlerts}
            disabled={alerts.length === 0}
            accessibilityRole="button"
            accessibilityState={{ disabled: alerts.length === 0 }}
            style={[styles.actionLink, alerts.length === 0 && styles.disabledAction]}
          >
            <Text style={[styles.linkText, { color: colors.muted }]}>Clear</Text>
          </Pressable>
        </View>
      </View>

      <FlatList
        data={alerts}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <View
            style={[
              styles.emptyCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <CheckCircle2 size={28} color={STATUS_COLORS.moving} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>
              No fleet alerts
            </Text>
            <Text style={[styles.emptySub, { color: colors.muted }]}>
              Stale GPS, offline transitions, and recoveries will appear here.
            </Text>
          </View>
        }
        renderItem={({ item, index }) => {
          const Icon =
            item.type === 'offline'
              ? WifiOff
              : item.type === 'recovered'
                ? CheckCircle2
                : AlertTriangle
          const iconColor =
            item.type === 'offline'
              ? STATUS_COLORS.offline
              : item.type === 'recovered'
                ? STATUS_COLORS.moving
                : STATUS_COLORS.stale

          return (
            <Animated.View
              entering={FadeInRight.delay(Math.min(index, 8) * 35).duration(240)}
              exiting={FadeOutLeft.duration(180)}
            >
              <Pressable
                onPress={() => {
                  markAlertRead(item.id)
                  selectBus(item.bus_id)
                  router.navigate('/')
                }}
                style={[
                  styles.alertCard,
                  {
                    backgroundColor: item.read
                      ? colors.card
                      : `${colors.accent}12`,
                    borderColor: item.read ? colors.border : colors.accent,
                    borderLeftColor: iconColor,
                    borderLeftWidth: 4,
                  },
                ]}
              >
                <Icon size={18} color={iconColor} />
                <View style={styles.alertBody}>
                  <Text style={[styles.alertMsg, { color: colors.text }]}>
                    {item.message}
                  </Text>
                  <Text style={[styles.alertAge, { color: colors.muted }]}>
                    {formatRelativeAge(
                      new Date(item.time).toISOString(),
                      nowMs,
                      serverOffsetMs,
                    )}
                  </Text>
                </View>
              </Pressable>
            </Animated.View>
          )
        }}
      />
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
  },
  title: { fontSize: 20, fontWeight: '700' },
  headerActions: { flexDirection: 'row', gap: 14 },
  actionLink: { paddingVertical: 8, paddingHorizontal: 4, minHeight: 36 },
  disabledAction: { opacity: 0.45 },
  linkText: { fontSize: 13, fontWeight: '600' },
  list: { paddingHorizontal: 14, paddingBottom: 20, gap: 8 },
  emptyCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 28,
    alignItems: 'center',
    marginTop: 20,
    gap: 8,
  },
  emptyTitle: { fontSize: 15, fontWeight: '700' },
  emptySub: { fontSize: 12, textAlign: 'center' },
  alertCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  alertBody: { flex: 1 },
  alertMsg: { fontSize: 14, fontWeight: '600' },
  alertAge: { fontSize: 11, marginTop: 2 },
})
