import { Fragment, useEffect, useState } from 'react'
import { Linking, Platform, Pressable, Text, View } from 'react-native'
import { AuthScaffold } from '../../src/components/AuthScaffold'
import { AuthField, AuthError, AuthLink } from '../../src/components/authui'
import { Button } from '../../src/components/ui/Button'
import { ArrowRight } from '../../src/components/ui/icons'
import { ServerChoice } from '../../src/components/auth/ServerChoice'
import { ServerDisclosure, useServerFirst } from '../../src/components/auth/ServerDisclosure'
import { DemoButton } from '../../src/components/auth/DemoButton'
import { apiErrorCode, demoMode, needsOwnServerUrl, registrationOpen, uiMessage, useTranslation, type UiMessage } from '@lyftr/shared'
import { accountOffered, useAuthStore, useServerInfo, useServerStore } from '../../src/lib/lyftr'
import { looksLikeEmail } from '../../src/lib/emailShape'
import { useClearAuthErrorOnFocus } from '../../src/lib/useClearAuthErrorOnFocus'
import { useTypedAddress } from '../../src/lib/useTypedAddress'
import { useTheme } from '../../src/theme/useTheme'
import { preloadHome } from '../../src/lib/preloadRoutes'
import { PRIVACY_URL } from '../../src/lib/siteLinks'
import { linkProps } from '../../src/components/ui/link'
import { PRESS, TOUCH_MIN } from '../../src/components/ui/interaction'

export default function Login() {
  const { t } = useTranslation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [localError, setLocalError] = useState<UiMessage | null>(null)
  const login = useAuthStore((s) => s.login)
  // Still busy once signed in: this screen stays up until the app knows where to go next.
  const signingIn = useAuthStore((s) => s.isLoading || s.isAuthenticated)
  // A password typed for one server is not carried to another, however the address was changed.
  const address = useTypedAddress(() => setPassword(''))
  const loading = signingIn || address.settling
  const error = useAuthStore((s) => s.error)
  const clearError = useAuthStore((s) => s.clearError)
  useClearAuthErrorOnFocus(setLocalError)
  const { colors } = useTheme()
  const serverInfo = useServerInfo()
  const isOpen = registrationOpen(serverInfo)
  const urlStep = useServerStore(needsOwnServerUrl)
  const serverFirst = useServerFirst()
  const hosted = useServerStore((s) => s.cloudOffered && s.choice === 'cloud')
  useEffect(preloadHome, [])

  // Clear both the client-side and the server error when a field is edited.
  const onChange = (setter: (t: string) => void) => (t: string) => {
    clearError()
    setLocalError(null)
    setter(t)
  }

  // Validate only on submit (not while typing): the browser's `required`/`type=email`
  // equivalent, surfaced as an error after the user presses Sign in.
  const submit = async () => {
    if (!looksLikeEmail(email)) { setLocalError({ key: 'auth.validation.emailInvalid' }); return }
    if (!password) { setLocalError({ key: 'auth.validation.passwordRequired' }); return }
    setLocalError(null)
    const typed = await address.settle()
    if ('failure' in typed) { setLocalError(typed.failure); return }
    if (typed.ask) { setLocalError({ key: 'auth.validation.passwordAgain' }); return }
    try { await login(email.trim(), password) } catch {}
  }

  const shownError = localError || error
  // What is wrong with one field is said under it; the rest above the button.
  const serverCode = !localError && error ? apiErrorCode(error.cause) : undefined
  const emailError = localError?.key === 'auth.validation.emailInvalid' ? uiMessage(localError) : null
  const passwordError = localError?.key === 'auth.validation.passwordRequired' || localError?.key === 'auth.validation.passwordAgain' || serverCode === 'INVALID_CREDENTIALS' ? uiMessage(shownError!) : null

  const body = { color: colors.txSecondary, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 14 } as const

  // A closed server says so instead of offering a link that 403s on submit, but it does still
  // say so, rather than leaving someone who came to sign up hunting for a button that is not
  // there (mastodon/mastodon#21556).
  const otherScreen = (
    <View style={{ marginTop: 12, alignItems: 'center' }}>
      {isOpen || urlStep ? (
        <View style={{ flexDirection: 'row', gap: 5, alignItems: 'center' }}>
          <Text style={body}>{t('auth.login.newHere')}</Text>
          <AuthLink href="/register">{t('auth.login.createAccountLink')}</AuthLink>
        </View>
      ) : (
        <Text style={body}>{t('auth.closed.notice')}</Text>
      )}
    </View>
  )

  // One element with one key, whatever is drawn around it: what Connect found out is in it.
  const server = (
    <ServerDisclosure key="server">
      <ServerChoice settle={address.form} locked={loading} onChange={() => { clearError(); setLocalError(null); setPassword('') }} />
    </ServerDisclosure>
  )

  return (
    <AuthScaffold heading={t('auth.login.heading')} subtitle={t('auth.login.subtitle')}>
      {[
        serverFirst ? server : null,
        // No credential field while there is no server for it to go to.
        urlStep ? null : (
          <Fragment key="form">
            <AuthField
              id="email"
              label={t('auth.field.email')}
              value={email}
              onChangeText={onChange(setEmail)}
              error={emailError}
              keyboardType="email-address"
              // Browser autofill tokens, as the Vite page had; native keeps its defaults.
              autoComplete={Platform.OS === 'web' ? 'email' : undefined}
              placeholder={t('auth.field.emailPlaceholder')}
            />
            <AuthField
              id="password"
              label={t('auth.field.password')}
              password
              value={password}
              onChangeText={onChange(setPassword)}
              error={passwordError}
              autoComplete={Platform.OS === 'web' ? 'current-password' : undefined}
              onSubmitEditing={submit}
            />
            {shownError && !emailError && !passwordError ? <AuthError message={uiMessage(shownError)} /> : null}
            {/* A server without mail can send no reset; its owner can set a new password. */}
            {hosted || serverInfo?.password_reset ? null : <Text style={[body, { marginTop: 14, textAlign: 'center' }]}>{t('auth.login.forgotOwn')}</Text>}
            <View style={{ marginTop: 26 }}>
              <Button size="pill" title={t('auth.login.submit')} onPress={submit} loading={loading} loadingTitle={t('auth.login.submit')} trailingIcon={ArrowRight} />
            </View>
          </Fragment>
        ),
        <Fragment key="other">{otherScreen}</Fragment>,
        urlStep || accountOffered ? null : <DemoButton key="demo" demoEnabled={demoMode(serverInfo)} signIn={login} onFailed={setLocalError} />,
        serverFirst ? null : server,
      ]}
      <View style={{ marginTop: 16, paddingBottom: 16, alignItems: 'center' }}>
        <Pressable
          {...linkProps(PRIVACY_URL, () => { Linking.openURL(PRIVACY_URL).catch(() => {}) })}
          className={PRESS.control}
          style={{ minWidth: TOUCH_MIN, minHeight: TOUCH_MIN, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ color: colors.txSecondary, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 13, textDecorationLine: 'underline' }}>
            {t('auth.login.privacyLink')}
          </Text>
        </Pressable>
      </View>
    </AuthScaffold>
  )
}
