import { useState } from 'react'
import { Linking, Platform, Pressable, Text, View } from 'react-native'
import { AuthScaffold } from '../../src/components/AuthScaffold'
import { IconInput, GradientButton, AuthDivider, AuthError, AuthLink, Footer } from '../../src/components/authui'
import { ServerChoice } from '../../src/components/auth/ServerChoice'
import { DemoButton } from '../../src/components/auth/DemoButton'
import { demoMode, needsOwnServerUrl, registrationOpen, uiMessage, useTranslation, type UiMessage } from '@lyftr/shared'
import { useAuthStore, useServerInfo, useServerStore } from '../../src/lib/lyftr'
import { useClearAuthErrorOnFocus } from '../../src/lib/useClearAuthErrorOnFocus'
import { useTheme } from '../../src/theme/useTheme'
import { PRIVACY_URL } from '../../src/lib/siteLinks'
import { linkProps } from '../../src/components/ui/link'
import { PRESS, TOUCH_MIN } from '../../src/components/ui/interaction'

// Same intent as the web's <input type=email required>: a lightweight shape check,
// not RFC validation — the server has the final say.
const EMAIL_RE = /^\S+@\S+\.\S+$/

export default function Login() {
  const { t } = useTranslation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [localError, setLocalError] = useState<UiMessage | null>(null)
  const login = useAuthStore((s) => s.login)
  const loading = useAuthStore((s) => s.isLoading)
  const error = useAuthStore((s) => s.error)
  const clearError = useAuthStore((s) => s.clearError)
  useClearAuthErrorOnFocus(setLocalError)
  const { colors } = useTheme()
  const serverInfo = useServerInfo()
  const isOpen = registrationOpen(serverInfo)
  const urlStep = useServerStore(needsOwnServerUrl)

  // Clear both the client-side and the server error when a field is edited.
  const onChange = (setter: (t: string) => void) => (t: string) => {
    clearError()
    setLocalError(null)
    setter(t)
  }

  // Validate only on submit (not while typing): the browser's `required`/`type=email`
  // equivalent, surfaced as an error after the user presses Sign in.
  const submit = async () => {
    if (!EMAIL_RE.test(email.trim())) { setLocalError({ key: 'auth.validation.emailInvalid' }); return }
    if (!password) { setLocalError({ key: 'auth.validation.passwordRequired' }); return }
    setLocalError(null)
    try { await login(email.trim(), password) } catch {}
  }
  const demoFailed = (err: unknown) => setLocalError({ key: 'auth.login.demoFailed', cause: err })

  const shownError = localError || error

  return (
    <AuthScaffold heading={t('auth.login.heading')} subtitle={t('auth.login.subtitle')}>
      {/* A password typed for one server is not carried to another. */}
      <ServerChoice onChange={() => { clearError(); setLocalError(null); setPassword('') }} />
      {urlStep ? null : (
        <>
          <IconInput
            id="email"
            label={t('auth.field.email')}
            icon="mail"
            value={email}
            onChangeText={onChange(setEmail)}
            keyboardType="email-address"
            // Browser autofill tokens, as the Vite page had; native keeps its defaults.
            autoComplete={Platform.OS === 'web' ? 'email' : undefined}
            placeholder={t('auth.field.emailPlaceholder')}
          />
          <IconInput
            id="password"
            label={t('auth.field.password')}
            icon="lock"
            password
            value={password}
            onChangeText={onChange(setPassword)}
            autoComplete={Platform.OS === 'web' ? 'current-password' : undefined}
            placeholder="••••••••"
            onSubmitEditing={submit}
          />
          {shownError ? <AuthError message={uiMessage(shownError)} /> : null}
          <GradientButton title={t('auth.login.submit')} onPress={submit} loading={loading} />
          <AuthDivider />
          <DemoButton demoEnabled={demoMode(serverInfo)} signIn={login} onFailed={demoFailed} />
        </>
      )}
      {/* A closed server says so instead of offering a link that 403s on submit — but it
          does still say so, rather than leaving someone who came to sign up hunting for a
          button that is not there (mastodon/mastodon#21556). */}
      <Footer>
        {isOpen || urlStep ? (
          <View style={{ flexDirection: 'row', gap: 5 }}>
            <Text style={{ color: colors.txSecondary, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 14 }}>{t('auth.login.newHere')}</Text>
            <AuthLink href="/register">{t('auth.login.createAccountLink')}</AuthLink>
          </View>
        ) : (
          <Text style={{ color: colors.txSecondary, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 14 }}>
            {t('auth.closed.notice')}
          </Text>
        )}
        <Pressable
          {...linkProps(PRIVACY_URL, () => { Linking.openURL(PRIVACY_URL).catch(() => {}) })}
          className={PRESS.control}
          // 13 clears the box AuthLink pads out below the line above, so the two targets don't overlap.
          style={{ marginTop: 13, minWidth: TOUCH_MIN, minHeight: TOUCH_MIN, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ color: colors.txSecondary, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 13, textDecorationLine: 'underline' }}>
            {t('auth.login.privacyLink')}
          </Text>
        </Pressable>
      </Footer>
    </AuthScaffold>
  )
}
