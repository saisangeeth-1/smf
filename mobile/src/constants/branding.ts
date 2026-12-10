import { useColorScheme } from 'react-native'
import { useFleetStore } from '../stores/fleetStore'
import type { BusStatus } from '../utils/status'

export const BRAND = {
  primary: '#095644',
  text: '#14243B',
  accent: '#2563EB',
  bgLight: '#F3F6FA',
  cardLight: '#FFFFFF',
  bgDark: '#0B1120',
  cardDark: '#0F172A',
} as const

export const STATUS_COLORS: Record<BusStatus, string> = {
  moving: '#16A34A',
  stopped: '#D97706',
  stale: '#EA580C',
  offline: '#DC2626',
}

export const STATUS_LABELS: Record<BusStatus, string> = {
  moving: 'Moving',
  stopped: 'Stopped',
  stale: 'Stale GPS',
  offline: 'Offline',
}

export function useAppTheme() {
  const systemScheme = useColorScheme()
  const preference = useFleetStore((s) => s.themePreference)
  const isDark =
    preference === 'dark' || (preference === 'system' && systemScheme === 'dark')

  return {
    isDark,
    colors: {
      bg: isDark ? BRAND.bgDark : BRAND.bgLight,
      card: isDark ? BRAND.cardDark : BRAND.cardLight,
      surface: isDark ? '#1E293B' : '#F8FAFC',
      border: isDark ? '#1E293B' : '#E2E8F0',
      text: isDark ? '#F1F5F9' : BRAND.text,
      muted: isDark ? '#94A3B8' : '#64748B',
      primary: isDark ? '#10B981' : BRAND.primary,
      accent: isDark ? '#60A5FA' : BRAND.accent,
    },
  }
}
