import { DarkTheme, DefaultTheme, Tabs, ThemeProvider } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import { Bell, Bus, MapPin, Settings } from 'lucide-react-native'
import { useEffect } from 'react'
import { StyleSheet } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { getStoredBackendUrl } from '../services/authClient'
import { LoginModal } from '../components/LoginModal'
import { useAppTheme } from '../constants/branding'
import {
  startFleetController,
  stopFleetController,
} from '../services/fleetController'
import { useFleetStore } from '../stores/fleetStore'

SplashScreen.preventAutoHideAsync().catch(() => undefined)

export default function RootLayout() {
  const { isDark, colors } = useAppTheme()
  const dataSourceMode = useFleetStore((s) => s.dataSourceMode)
  const authState = useFleetStore((s) => s.authState)
  const alerts = useFleetStore((s) => s.alerts)

  const unreadCount = alerts.reduce((acc, a) => (a.read ? acc : acc + 1), 0)

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.bg).catch(() => undefined)
  }, [colors.bg])

  useEffect(() => {
    let cancelled = false
    void getStoredBackendUrl().then((url) => {
      if (cancelled) return
      useFleetStore.getState().setApiBaseUrl(url)
      return startFleetController()
    }).finally(() => {
      if (!cancelled) SplashScreen.hideAsync().catch(() => undefined)
    })
    return () => {
      cancelled = true
      stopFleetController()
    }
  }, [dataSourceMode])

  const showLogin = dataSourceMode === 'live' && authState === 'unauthenticated'
  if (dataSourceMode === 'live' && authState === 'unknown') return null

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <ThemeProvider value={isDark ? DarkTheme : DefaultTheme}>
          {showLogin ? (
            <LoginModal />
          ) : (
            <Tabs
              screenOptions={{
                headerShown: false,
                tabBarActiveTintColor: colors.primary,
                tabBarInactiveTintColor: colors.muted,
                tabBarStyle: {
                  backgroundColor: colors.card,
                  borderTopColor: colors.border,
                },
                tabBarLabelStyle: {
                  fontSize: 11,
                  fontWeight: '600',
                },
              }}
            >
              <Tabs.Screen
                name="index"
                options={{
                  title: 'Map',
                  tabBarIcon: ({ color, size }) => (
                    <MapPin size={size} color={color} />
                  ),
                }}
              />
              <Tabs.Screen
                name="fleet"
                options={{
                  title: 'Fleet',
                  tabBarIcon: ({ color, size }) => (
                    <Bus size={size} color={color} />
                  ),
                }}
              />
              <Tabs.Screen
                name="alerts"
                options={{
                  title: 'Alerts',
                  tabBarBadge: unreadCount > 0 ? unreadCount : undefined,
                  tabBarIcon: ({ color, size }) => (
                    <Bell size={size} color={color} />
                  ),
                }}
              />
              <Tabs.Screen
                name="settings"
                options={{
                  title: 'Settings',
                  tabBarIcon: ({ color, size }) => (
                    <Settings size={size} color={color} />
                  ),
                }}
              />
              <Tabs.Screen
                name="explore"
                options={{
                  href: null,
                }}
              />
            </Tabs>
          )}
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
})
