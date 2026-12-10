import { Lock, ShieldCheck } from 'lucide-react-native'
import { useState } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useAppTheme } from '../constants/branding'
import { AuthClientError, loginAdmin } from '../services/authClient'
import { startFleetController } from '../services/fleetController'
import { useFleetStore } from '../stores/fleetStore'

export function LoginModal() {
  const { colors } = useAppTheme()
  const apiBaseUrl = useFleetStore((s) => s.apiBaseUrl)
  const setDataSourceMode = useFleetStore((s) => s.setDataSourceMode)
  const setAuthState = useFleetStore((s) => s.setAuthState)

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleLogin = async () => {
    if (!username.trim() || !password) {
      setError('Enter both username and password.')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      const session = await loginAdmin(apiBaseUrl, username.trim(), password)
      setPassword('')
      setAuthState('authenticated', session.username)
      await startFleetController()
    } catch (err) {
      setError(
        err instanceof AuthClientError
          ? err.message
          : 'Unable to reach the backend server.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.container, { backgroundColor: colors.bg }]}
    >
      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={styles.brandRow}>
          <View style={[styles.iconBox, { backgroundColor: colors.primary }]}>
            <ShieldCheck size={22} color="#FFFFFF" />
          </View>
          <View style={styles.titleWrap}>
            <Text style={[styles.title, { color: colors.text }]}>
              SJIT Smart Fleet
            </Text>
            <Text style={[styles.subtitle, { color: colors.muted }]}>
              Transport Administrator Sign In
            </Text>
          </View>
        </View>

        <Text style={[styles.label, { color: colors.muted }]}>Username</Text>
        <TextInput
          value={username}
          onChangeText={setUsername}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!submitting}
          placeholder="Admin username"
          placeholderTextColor={colors.muted}
          style={[
            styles.input,
            {
              color: colors.text,
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        />

        <Text style={[styles.label, { color: colors.muted }]}>Password</Text>
        <TextInput
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          editable={!submitting}
          placeholder="Password"
          placeholderTextColor={colors.muted}
          style={[
            styles.input,
            {
              color: colors.text,
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        />

        {error && <Text style={styles.errorText}>{error}</Text>}

        <Pressable
          onPress={() => void handleLogin()}
          disabled={submitting}
          style={[styles.submitBtn, { backgroundColor: colors.primary }]}
        >
          {submitting ? (
            <ActivityIndicator color="#FFFFFF" size="small" />
          ) : (
            <Lock size={16} color="#FFFFFF" />
          )}
          <Text style={styles.submitText}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => {
            setDataSourceMode('mock')
            void startFleetController()
          }}
          style={styles.mockFallback}
        >
          <Text style={[styles.mockText, { color: colors.accent }]}>
            Switch to Mock Mode (Demo)
          </Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 18,
  },
  iconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleWrap: {
    flex: 1,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
    marginTop: 10,
  },
  input: {
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  errorText: {
    color: '#DC2626',
    fontSize: 12,
    marginTop: 10,
    fontWeight: '500',
  },
  submitBtn: {
    height: 44,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 18,
  },
  submitText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  mockFallback: {
    marginTop: 14,
    alignItems: 'center',
    paddingVertical: 6,
  },
  mockText: {
    fontSize: 13,
    fontWeight: '600',
  },
})
