import {
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  Navigation,
  Share2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react-native'
import { useEffect } from 'react'
import {
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { STATUS_COLORS, STATUS_LABELS, useAppTheme } from '../constants/branding'
import { SPRING_SHEET, SPRING_SNAPPY } from '../motion/presets'
import type { TelemetryReading } from '../types/telemetry'
import { formatRelativeAge, formatTime } from '../utils/format'
import { computeBusStatus } from '../utils/status'

interface BusDetailsSheetProps {
  reading: TelemetryReading | null
  routeName: string
  registration?: string
  followBus: boolean
  nowMs: number
  serverOffsetMs: number
  onToggleFollow: (follow: boolean) => void
  onClose: () => void
}

export function BusDetailsSheet({
  reading,
  routeName,
  registration,
  followBus,
  nowMs,
  serverOffsetMs,
  onToggleFollow,
  onClose,
}: BusDetailsSheetProps) {
  const { colors } = useAppTheme()
  const insets = useSafeAreaInsets()
  const reduced = useReducedMotion()

  const translateY = useSharedValue(280)
  const startY = useSharedValue(0)
  const buttonScale = useSharedValue(1)

  useEffect(() => {
    if (reading) {
      translateY.set(reduced ? 0 : withSpring(0, SPRING_SHEET))
    }
  }, [reading?.bus_id, reading, reduced, translateY])

  const panGesture = Gesture.Pan()
    .onStart(() => {
      startY.set(translateY.value)
    })
    .onUpdate((e) => {
      const next = startY.value + e.translationY
      // Rubber-band resistance when dragging upward past 0
      translateY.set(next < 0 ? next * 0.25 : next)
    })
    .onEnd((e) => {
      if (e.translationY > 85 || e.velocityY > 500) {
        translateY.set(
          withSpring(340, SPRING_SHEET, (finished) => {
            if (finished) {
              runOnJS(onClose)()
            }
          }),
        )
      } else {
        translateY.set(withSpring(0, SPRING_SHEET))
      }
    })

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }))

  const pressStyle = useAnimatedStyle(() => ({
    transform: [{ scale: buttonScale.value }],
  }))

  if (!reading) return null

  const status = computeBusStatus(reading, nowMs, serverOffsetMs)
  const statusColor = STATUS_COLORS[status]
  const coordsText = `${reading.latitude.toFixed(6)}, ${reading.longitude.toFixed(6)}`

  const handleShareCoords = async () => {
    await Share.share({
      message: `${reading.bus_id} (${routeName}): ${coordsText} · ${reading.speed_kmh.toFixed(1)} km/h`,
    }).catch(() => undefined)
  }

  return (
    <GestureDetector gesture={panGesture}>
      <Animated.View
        style={[
          styles.sheet,
          sheetStyle,
          {
            backgroundColor: colors.card,
            borderColor: colors.border,
            paddingBottom: Math.max(14, insets.bottom + 8),
          },
        ]}
        accessibilityViewIsModal={false}
      >
        <View style={styles.handleBarWrap}>
          <View style={[styles.handleBar, { backgroundColor: colors.border }]} />
        </View>

        <View style={styles.headerRow}>
          <View style={styles.titleCol}>
            <View style={styles.titleLine}>
              <Text style={[styles.busTitle, { color: colors.text }]}>
                {reading.bus_id}
              </Text>
              <View
                style={[
                  styles.statusPill,
                  { backgroundColor: `${statusColor}20`, borderColor: statusColor },
                ]}
              >
                <View style={[styles.dot, { backgroundColor: statusColor }]} />
                <Text style={[styles.statusLabel, { color: statusColor }]}>
                  {STATUS_LABELS[status]}
                </Text>
              </View>
            </View>
            <Text style={[styles.subTitle, { color: colors.muted }]} numberOfLines={1}>
              {routeName}
              {registration ? ` · ${registration}` : ''}
            </Text>
          </View>

          <Pressable
            onPress={onClose}
            hitSlop={10}
            accessibilityLabel="Close bus details"
            style={[styles.closeBtn, { backgroundColor: colors.surface }]}
          >
            <X size={18} color={colors.muted} />
          </Pressable>
        </View>

        <View
          style={[
            styles.metricsBox,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.metricCell}>
            <Text style={[styles.metricLabel, { color: colors.muted }]}>SPEED</Text>
            <Text style={[styles.metricValue, { color: colors.text }]}>
              {reading.speed_kmh.toFixed(1)} km/h
            </Text>
          </View>
          <View style={styles.metricCell}>
            <Text style={[styles.metricLabel, { color: colors.muted }]}>HEADING</Text>
            <View style={styles.headingRow}>
              <Navigation
                size={14}
                color={colors.primary}
                style={{ transform: [{ rotate: `${reading.heading_deg}deg` }] }}
              />
              <Text style={[styles.metricValue, { color: colors.text }]}>
                {Math.round(reading.heading_deg)}°
              </Text>
            </View>
          </View>
          <View style={styles.metricCell}>
            <Text style={[styles.metricLabel, { color: colors.muted }]}>SEQ</Text>
            <Text style={[styles.metricValue, { color: colors.text }]}>
              #{reading.sequence}
            </Text>
          </View>
        </View>

        <View style={styles.metaList}>
          <View style={styles.metaRow}>
            <View style={styles.metaIconLabel}>
              {reading.gps_valid ? (
                <CheckCircle2 size={14} color={STATUS_COLORS.moving} />
              ) : (
                <AlertTriangle size={14} color={STATUS_COLORS.stale} />
              )}
              <Text style={[styles.metaKey, { color: colors.muted }]}>
                {reading.gps_valid ? 'GPS valid' : 'GPS invalid'}
              </Text>
            </View>
            <Text style={[styles.metaVal, { color: colors.text }]}>
              {formatTime(reading.fix_time)} ({formatRelativeAge(reading.fix_time, nowMs, serverOffsetMs)})
            </Text>
          </View>

          <View style={styles.metaRow}>
            <View style={styles.metaIconLabel}>
              {status === 'offline' ? (
                <WifiOff size={14} color={STATUS_COLORS.offline} />
              ) : (
                <Wifi size={14} color={colors.primary} />
              )}
              <Text style={[styles.metaKey, { color: colors.muted }]}>Contact</Text>
            </View>
            <Text style={[styles.metaVal, { color: colors.text }]}>
              {formatTime(reading.received_at)} ({formatRelativeAge(reading.received_at, nowMs, serverOffsetMs)})
            </Text>
          </View>

          <View style={styles.metaRow}>
            <Text style={[styles.metaKey, { color: colors.muted }]}>Coordinates</Text>
            <Text style={[styles.metaVal, { color: colors.text }]}>{coordsText}</Text>
          </View>
        </View>

        <Animated.View style={[styles.actionsRow, pressStyle]}>
          <Pressable
            onPressIn={() => {
              buttonScale.set(withSpring(0.96, SPRING_SNAPPY))
            }}
            onPressOut={() => {
              buttonScale.set(withSpring(1, SPRING_SNAPPY))
            }}
            onPress={() => onToggleFollow(!followBus)}
            accessibilityRole="button"
            accessibilityState={{ selected: followBus }}
            style={[
              styles.actionBtn,
              {
                backgroundColor: followBus ? colors.primary : colors.surface,
                borderColor: followBus ? colors.primary : colors.border,
              },
            ]}
          >
            <Crosshair size={16} color={followBus ? '#FFFFFF' : colors.text} />
            <Text
              style={[
                styles.actionText,
                { color: followBus ? '#FFFFFF' : colors.text },
              ]}
            >
              {followBus ? 'Following' : 'Follow bus'}
            </Text>
          </Pressable>

          <Pressable
            onPressIn={() => {
              buttonScale.set(withSpring(0.96, SPRING_SNAPPY))
            }}
            onPressOut={() => {
              buttonScale.set(withSpring(1, SPRING_SNAPPY))
            }}
            onPress={() => void handleShareCoords()}
            accessibilityRole="button"
            style={[
              styles.actionBtn,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Share2 size={16} color={colors.text} />
            <Text style={[styles.actionText, { color: colors.text }]}>
              Share location
            </Text>
          </Pressable>
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  )
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 8,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 6,
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
  },
  handleBarWrap: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  handleBar: {
    width: 38,
    height: 4,
    borderRadius: 2,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  titleCol: {
    flex: 1,
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  busTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  statusLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  subTitle: {
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricsBox: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginTop: 10,
  },
  metricCell: {
    flex: 1,
  },
  metricLabel: {
    fontSize: 10,
    fontWeight: '600',
  },
  metricValue: {
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  metaList: {
    marginTop: 10,
    gap: 6,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  metaIconLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaKey: {
    fontSize: 12,
  },
  metaVal: {
    fontSize: 12,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  actionBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  actionText: {
    fontSize: 13,
    fontWeight: '600',
  },
})
