import { LogOut, Moon, Radio, Server, Sun } from 'lucide-react-native'
import { useState } from 'react'
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useAppTheme } from '../constants/branding'
import { logoutAdmin, saveBackendUrl } from '../services/authClient'
import {
  setMockFleetSize,
  setMockPlaybackSpeed,
  startFleetController,
} from '../services/fleetController'
import type {
  FleetSizeOption,
  PlaybackSpeed,
} from '../services/mockFleetDataSource'
import { normalizeBackendUrl } from '../services/backendUrl'
import { useFleetStore, type ThemePreference } from '../stores/fleetStore'

const THEME_OPTIONS: { key: ThemePreference; label: string }[] = [
  { key: 'system', label: 'System' },
  { key: 'light', label: 'Light' },
  { key: 'dark', label: 'Dark' },
]

const FLEET_SIZES: FleetSizeOption[] = [10, 30, 60, 120]
const SPEEDS: PlaybackSpeed[] = [1, 2, 5]

export default function SettingsScreen() {
  const { isDark, colors } = useAppTheme()
  const themePreference = useFleetStore((s) => s.themePreference)
  const dataSourceMode = useFleetStore((s) => s.dataSourceMode)
  const mockSize = useFleetStore((s) => s.mockFleetSize)
  const mockSpeed = useFleetStore((s) => s.mockPlaybackSpeed)
  const apiBaseUrl = useFleetStore((s) => s.apiBaseUrl)
  const authUsername = useFleetStore((s) => s.authUsername)
  const counters = useFleetStore((s) => s.counters)

  const setThemePreference = useFleetStore((s) => s.setThemePreference)
  const setDataSourceMode = useFleetStore((s) => s.setDataSourceMode)
  const setApiBaseUrl = useFleetStore((s) => s.setApiBaseUrl)
  const setAuthState = useFleetStore((s) => s.setAuthState)

  const [urlDraft, setUrlDraft] = useState(apiBaseUrl)
  const [urlError, setUrlError] = useState<string | null>(null)

  async function applyBackendUrl() {
    const url = normalizeBackendUrl(urlDraft)
    if (!url) {
      setUrlError('Enter an HTTPS origin or the local ADB reverse URL.')
      return
    }
    setUrlError(null)
    try {
      await saveBackendUrl(url)
      if (url !== apiBaseUrl) {
        useFleetStore.getState().resetFleet()
        setApiBaseUrl(url)
      }
      await startFleetController()
    } catch {
      setUrlError('Could not save the backend URL.')
    }
  }

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.container, { backgroundColor: colors.bg }]}
    >
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={[styles.title, { color: colors.text }]}>Settings</Text>

        {/* Theme card */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View style={styles.cardHeader}>
            {isDark ? (
              <Moon size={16} color={colors.primary} />
            ) : (
              <Sun size={16} color={colors.primary} />
            )}
            <Text style={[styles.cardTitle, { color: colors.text }]}>
              Appearance
            </Text>
          </View>
          <View style={styles.segmentRow}>
            {THEME_OPTIONS.map((opt) => {
              const active = themePreference === opt.key
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => setThemePreference(opt.key)}
                  style={[
                    styles.segmentBtn,
                    {
                      backgroundColor: active ? colors.primary : colors.surface,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      { color: active ? '#FFFFFF' : colors.text },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </View>

        {/* Data source card */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View style={styles.cardHeader}>
            <Radio size={16} color={colors.primary} />
            <Text style={[styles.cardTitle, { color: colors.text }]}>
              Telemetry Source
            </Text>
          </View>
          <View style={styles.segmentRow}>
            {(['mock', 'live'] as const).map((mode) => {
              const active = dataSourceMode === mode
              return (
                <Pressable
                  key={mode}
                  onPress={() => {
                    if (mode !== dataSourceMode) {
                      setDataSourceMode(mode)
                    }
                  }}
                  style={[
                    styles.segmentBtn,
                    {
                      backgroundColor: active ? colors.primary : colors.surface,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      { color: active ? '#FFFFFF' : colors.text },
                    ]}
                  >
                    {mode === 'mock' ? 'Mock (Demo)' : 'Live Backend'}
                  </Text>
                </Pressable>
              )
            })}
          </View>

          {dataSourceMode === 'mock' ? (
            <View style={styles.mockSection}>
              <Text style={[styles.subLabel, { color: colors.muted }]}>
                Simulated Buses
              </Text>
              <View style={styles.segmentRow}>
                {FLEET_SIZES.map((sz) => {
                  const active = mockSize === sz
                  return (
                    <Pressable
                      key={sz}
                      onPress={() => {
                        setMockFleetSize(sz)
                      }}
                      style={[
                        styles.segmentBtn,
                        {
                          backgroundColor: active ? colors.accent : colors.surface,
                          borderColor: active ? colors.accent : colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.segmentText,
                          { color: active ? '#FFFFFF' : colors.text },
                        ]}
                      >
                        {sz}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>

              <Text style={[styles.subLabel, { color: colors.muted }]}>
                Playback Speed
              </Text>
              <View style={styles.segmentRow}>
                {SPEEDS.map((sp) => {
                  const active = mockSpeed === sp
                  return (
                    <Pressable
                      key={sp}
                      onPress={() => {
                        setMockPlaybackSpeed(sp)
                      }}
                      style={[
                        styles.segmentBtn,
                        {
                          backgroundColor: active ? colors.accent : colors.surface,
                          borderColor: active ? colors.accent : colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.segmentText,
                          { color: active ? '#FFFFFF' : colors.text },
                        ]}
                      >
                        {sp}x
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
            </View>
          ) : (
            <View style={styles.mockSection}>
              <Text style={[styles.subLabel, { color: colors.muted }]}>
                Backend Base URL (HTTPS / ADB reverse)
              </Text>
              <TextInput
                value={urlDraft}
                onChangeText={setUrlDraft}
                autoCapitalize="none"
                autoCorrect={false}
                style={[
                  styles.urlInput,
                  {
                    color: colors.text,
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              />
              {urlError && <Text style={{ color: colors.muted }}>{urlError}</Text>}
              <Pressable
                onPress={() => void applyBackendUrl()}
                style={[styles.applyBtn, { backgroundColor: colors.accent }]}
              >
                <Text style={styles.applyText}>Apply & Reconnect</Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  void logoutAdmin(apiBaseUrl).finally(() => {
                    setAuthState('unauthenticated', null)
                  })
                }}
                style={[
                  styles.logoutBtn,
                  { borderColor: '#DC2626', backgroundColor: colors.surface },
                ]}
              >
                <LogOut size={15} color="#DC2626" />
                <Text style={styles.logoutText}>
                  Sign out ({authUsername ?? 'admin'})
                </Text>
              </Pressable>
            </View>
          )}
        </View>

        {/* Diagnostics */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View style={styles.cardHeader}>
            <Server size={16} color={colors.primary} />
            <Text style={[styles.cardTitle, { color: colors.text }]}>
              Ingest Diagnostics
            </Text>
          </View>
          <Text style={[styles.diagLine, { color: colors.muted }]}>
            Accepted: {counters.accepted} · Invalid: {counters.invalid} · Duplicate: {counters.duplicate} · Out-of-order: {counters.outOfOrder}
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 14, gap: 12 },
  title: { fontSize: 20, fontWeight: '700', marginBottom: 4 },
  card: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: '700' },
  segmentRow: { flexDirection: 'row', gap: 8 },
  segmentBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentText: { fontSize: 13, fontWeight: '600' },
  mockSection: { gap: 8, marginTop: 4 },
  subLabel: { fontSize: 12, fontWeight: '600', marginTop: 4 },
  urlInput: {
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13,
  },
  applyBtn: {
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
  logoutBtn: {
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 4,
  },
  logoutText: { color: '#DC2626', fontSize: 13, fontWeight: '600' },
  diagLine: { fontSize: 12, fontVariant: ['tabular-nums'] },
})
