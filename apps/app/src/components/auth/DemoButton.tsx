import { useRef, useState } from 'react'
import { Platform, Text, View } from 'react-native'
import { demoMode, testServerConnection, useTranslation, type UiMessage } from '@lyftr/shared'
import { useAuthStore, useServerStore } from '../../lib/lyftr'
import { DEMO_EMAIL, DEMO_PASSWORD, DEMO_URL } from '../../lib/demo'
import { Button } from '../ui/Button'
import { Play } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'

export { DEMO_EMAIL, DEMO_PASSWORD, DEMO_URL }

// Someone else is signing in, or has: the demo must not move the app under them.
const signingIn = () => { const a = useAuthStore.getState(); return a.isLoading || a.isAuthenticated }

// The phone app: point at the public demo, then sign in as anyone would. Nothing moves unless the demo
// answers as one, and a refused sign-in moves back.
async function signInToDemo(signIn: Props['signIn'], onFailed: Props['onFailed']) {
  if (signingIn()) return
  const probe = await testServerConnection(DEMO_URL)
  if (!probe.ok || !demoMode(probe.info)) { onFailed({ key: 'auth.login.demoUnreachable' }); return }
  if (signingIn()) return
  await useServerStore.getState().enterDemo()
  // The phone or a server was chosen during that wait: the demo's account must not be sent there.
  if (!useServerStore.getState().demo) return
  try {
    await signIn(DEMO_EMAIL, DEMO_PASSWORD)
  } catch (cause) {
    await useServerStore.getState().leaveDemo()
    useAuthStore.getState().clearError()
    onFailed({ key: 'auth.login.demoFailed', cause })
  }
}

type Props = {
  // demoMode(serverInfo): on web the button follows the server's own flag, like the Vite app.
  // The phone app always offers it: it brings its own demo server.
  demoEnabled: boolean
  signIn: (email: string, password: string) => Promise<void>
  // Null clears what an earlier press said.
  onFailed: (message: UiMessage | null) => void
  // 'pill' where the buttons above it are pills (Welcome).
  size?: 'pill'
}

/** Signs in to the demo, once at a time: the button's press, and the sample-data row of Welcome back. */
export function useDemoSignIn(signIn: Props['signIn'], onFailed: Props['onFailed']) {
  const [busy, setBusy] = useState(false)
  // A ref as well as state: two presses in one frame both read the stale state.
  const inFlight = useRef(false)
  const press = () => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    onFailed(null)
    const run = Platform.OS === 'web'
      ? signIn(DEMO_EMAIL, DEMO_PASSWORD).catch((cause) => onFailed({ key: 'auth.login.demoFailed', cause }))
      : signInToDemo(signIn, onFailed)
    run.finally(() => { inFlight.current = false; setBusy(false) })
  }
  return { busy, press }
}

export function DemoButton({ demoEnabled, signIn, onFailed, size }: Props) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const isWeb = Platform.OS === 'web'
  const { busy, press } = useDemoSignIn(signIn, onFailed)
  if (isWeb && !demoEnabled) return null
  return (
    <View style={{ marginTop: 12 }}>
      <Button variant="secondary" size={size} title={t('auth.login.demo')} icon={Play} onPress={press} disabled={busy} />
      <Text style={{ marginTop: 6, textAlign: 'center', fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12.5, color: colors.txSecondary }}>
        {t(isWeb ? 'auth.login.demoHint' : 'auth.login.demoHintApp')}
      </Text>
    </View>
  )
}
