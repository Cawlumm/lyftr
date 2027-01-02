import { Fragment, useEffect, useRef, useState } from 'react'
import { Platform, Text, View, type TextInputInstance } from 'react-native'
import { AuthScaffold } from '../AuthScaffold'
import { PasswordRule } from '../ui'
import { AuthField, AuthError, AuthLink, AuthPill, Footer } from '../authui'
import { Button } from '../ui/Button'
import { ArrowRight } from '../ui/icons'
import {
  apiErrorCode, inviteRequired, needsOwnServerUrl, registrationOpen, termsLinks, lengthRuleLabel, matchRuleLabel,
  newPasswordRules, uiMessage, useTranslation, type UiMessage,
} from '@lyftr/shared'
import { refreshServerInfo, useAuthStore, useServerInfo, useServerStore } from '../../lib/lyftr'
import { looksLikeEmail } from '../../lib/emailShape'
import { ConsentBox } from './ConsentBox'
import { ServerChoice } from './ServerChoice'
import { ServerDisclosure, useServerFirst } from './ServerDisclosure'
import { preloadOnboarding } from '../../lib/preloadRoutes'
import { preloadFirstStepArt } from '../onboarding/preloadSteps'
import { useClearAuthErrorOnFocus } from '../../lib/useClearAuthErrorOnFocus'
import { useTypedAddress } from '../../lib/useTypedAddress'
import { useInviteAsked } from './useInviteAsked'
import { useTheme } from '../../theme/useTheme'

export function RegisterScreen() {
  const { t } = useTranslation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [consent, setConsent] = useState(false)
  const emailBox = useRef<TextInputInstance>(null)
  const passwordBox = useRef<TextInputInstance>(null)
  const confirmBox = useRef<TextInputInstance>(null)
  const inviteBox = useRef<TextInputInstance>(null)
  const [refusedCode, setRefusedCode] = useState<string | null>(null)
  // Only the email check lands here now — the password rules render under their own
  // fields as the user types (see below), so this holds the one error that has nowhere
  // else to go, plus whatever the server says.
  const [localError, setLocalError] = useState<UiMessage | null>(null)
  const register = useAuthStore((s) => s.register)
  // Still busy once signed in: this screen stays up until the app knows where to go next.
  const signingUp = useAuthStore((s) => s.isLoading || s.isAuthenticated)
  const address = useTypedAddress(() => { setPassword(''); setPasswordConfirm('') })
  const loading = signingUp || address.settling
  const error = useAuthStore((s) => s.error)
  const clearError = useAuthStore((s) => s.clearError)
  useClearAuthErrorOnFocus(setLocalError)
  const { colors } = useTheme()
  const info = useServerInfo()
  useEffect(() => {
    preloadOnboarding()
    preloadFirstStepArt()
  }, [])

  const { asked: askInvite, forget: forgetInvite } = useInviteAsked(info, refusedCode, refreshServerInfo)
  const terms = termsLinks(info)

  // A password, an invite code and an agreement belong to one server and to the documents it linked. When
  // the server changes on this screen, however that was done, or its terms do, neither carries over: a box ticked for
  // other terms would send consent nobody gave to these.
  const serverUrl = useServerStore((s) => s.serverUrl)
  const urlStep = useServerStore(needsOwnServerUrl)
  const serverFirst = useServerFirst()
  const termsUrl = terms?.terms
  const privacyUrl = terms?.privacy
  useEffect(() => {
    setConsent(false)
  }, [serverUrl, termsUrl, privacyUrl])
  useEffect(() => {
    setInviteCode('')
    forgetInvite()
  }, [serverUrl])

  const onChange = (setter: (t: string) => void) => (t: string) => {
    clearError()
    setLocalError(null)
    setter(t)
  }

  // Password rules come from @lyftr/shared, the same call web/src/pages/Register.tsx
  // makes. They used to be two hand-written checks per app, which is how the wording
  // drifted apart; now neither app can accept a password the other refuses.
  const rules = newPasswordRules({ password, confirm: passwordConfirm })
  const submit = async () => {
    // The button is always live: a dead one gives no reason and a screen reader cannot reach it.
    // It goes to the first field still missing.
    if (!looksLikeEmail(email)) { setLocalError({ key: 'auth.validation.emailInvalid' }); emailBox.current?.focus(); return }
    // The password rules say what is wrong under their fields.
    if (rules.length !== 'ok') { passwordBox.current?.focus(); return }
    if (rules.match !== 'ok') { confirmBox.current?.focus(); return }
    if (askInvite && inviteCode.trim() === '') { setLocalError({ key: 'auth.validation.inviteRequired' }); inviteBox.current?.focus(); return }
    if (terms && !consent) { setLocalError({ key: 'errors.api.codes.CONSENT_REQUIRED' }); return }
    setLocalError(null)
    setRefusedCode(null)
    const typed = await address.settle()
    if ('failure' in typed) { setLocalError(typed.failure); return }
    if (typed.info) {
      // What this server asks for was not on the page yet. A closed one says so itself.
      if (!registrationOpen(typed.info)) return
      if (typed.ask) { setLocalError({ key: 'auth.validation.passwordAgain' }); passwordBox.current?.focus(); return }
      if (inviteRequired(typed.info)) { setLocalError({ key: 'auth.validation.inviteRequired' }); return }
      if (termsLinks(typed.info)) { setLocalError({ key: 'errors.api.codes.CONSENT_REQUIRED' }); return }
    }
    try {
      await register(email.trim(), password, {
        inviteCode: askInvite ? inviteCode.trim() : undefined,
        consent: terms ? consent : undefined,
      })
    } catch (err) {
      const code = apiErrorCode(err)
      setRefusedCode(code ?? null)
      // The refusal is the truth and /info was out of date: ask again so the control, with its
      // real links, appears under the error. If the probe fails the sentence still stands.
      if (code === 'CONSENT_REQUIRED' && !terms) {
        void refreshServerInfo()
      }
    }
  }

  const shownError = localError || error
  // What is wrong with one field is said under it; the rest above the button.
  const serverCode = !localError && error ? apiErrorCode(error.cause) : undefined
  const said = shownError ? uiMessage(shownError) : null
  const emailError = localError?.key === 'auth.validation.emailInvalid' || serverCode === 'EMAIL_TAKEN' ? said : null
  const passwordError = localError?.key === 'auth.validation.passwordAgain' ? said : null
  const inviteError = askInvite && (localError?.key === 'auth.validation.inviteRequired' || serverCode === 'INVITE_CODE_INVALID') ? said : null

  // A closed server explains itself instead of letting someone fill in three fields and
  // meet a 403 on submit. The server choice stays: they may just be pointed at the wrong server.
  // Until a server is saved, what /info says is the cloud's, not theirs: the URL step comes first.
  const closed = !urlStep && !registrationOpen(info)
  // One element with one key, whatever is drawn around it: what Connect found out is in it.
  const server = (
    <ServerDisclosure key="server">
      <ServerChoice settle={address.form} locked={loading} onChange={() => { clearError(); setLocalError(null); setPassword(''); setPasswordConfirm('') }} />
    </ServerDisclosure>
  )

  const haveAccount = (
    <View style={{ marginTop: 12, flexDirection: 'row', gap: 5, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: colors.txSecondary, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 14 }}>{t('auth.register.haveAccountShort')}</Text>
      <AuthLink href="/login">{t('auth.register.signInLink')}</AuthLink>
    </View>
  )

  return (
    <AuthScaffold
      heading={t(closed ? 'auth.register.closedHeading' : 'auth.register.heading')}
      subtitle={t(closed ? 'auth.closed.notice' : 'auth.register.subtitleNative')}
    >
      {[
        serverFirst && !closed ? server : null,
        closed ? (
          <Fragment key="closed">
            <Text
              style={{
                color: colors.txSecondary,
                fontFamily: 'PlusJakartaSans_600SemiBold',
                fontSize: 14,
                lineHeight: 21,
                marginTop: 8,
              }}
            >
              {t('auth.register.closedBody')}
            </Text>
          </Fragment>
        ) : urlStep ? (
          // No credential field while there is no server for it to go to.
          <Footer key="step">{haveAccount}</Footer>
        ) : (
          <Fragment key="form">
            <AuthField
              ref={emailBox}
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
              ref={passwordBox}
              id="password"
              label={t('auth.field.password')}
              password
              value={password}
              onChangeText={onChange(setPassword)}
              error={passwordError}
              autoComplete={Platform.OS === 'web' ? 'new-password' : undefined}
            />
            <View className="gap-1.5 mt-2">
              <PasswordRule state={rules.length}>{lengthRuleLabel(password)}</PasswordRule>
            </View>
            <AuthField
              ref={confirmBox}
              id="password-confirm"
              label={t('auth.field.confirmPassword')}
              password
              value={passwordConfirm}
              onChangeText={onChange(setPasswordConfirm)}
              autoComplete={Platform.OS === 'web' ? 'new-password' : undefined}
              onSubmitEditing={askInvite || terms ? undefined : submit}
            />
            <View className="gap-1.5 mt-2">
              <PasswordRule state={rules.match}>{matchRuleLabel(rules.match)}</PasswordRule>
            </View>
            {askInvite ? (
              <AuthField
                ref={inviteBox}
                id="invite-code"
                label={t('auth.field.inviteCode')}
                value={inviteCode}
                onChangeText={onChange(setInviteCode)}
                error={inviteError}
                autoComplete="off"
                // With an agreement still to tick, Done only puts the keyboard away, which uncovers it.
                returnKeyType={terms ? 'done' : 'go'}
                onSubmitEditing={terms ? undefined : submit}
              />
            ) : null}
            {terms ? (
              <View style={{ marginTop: 16 }}>
                <ConsentBox terms={terms} checked={consent} onChange={(v) => { clearError(); setLocalError(null); setConsent(v) }} />
              </View>
            ) : null}
            {said && !emailError && !passwordError && !inviteError ? <AuthError message={said} /> : null}
            <View style={{ marginTop: 26 }}>
              <Button size="pill" title={t('auth.register.submit')} onPress={submit} loading={loading} loadingTitle={t('auth.register.submit')} trailingIcon={ArrowRight} />
            </View>
            {haveAccount}
          </Fragment>
        ),
        serverFirst && !closed ? null : server,
        closed ? (
          <View key="back" style={{ paddingTop: 28 }}>
            <AuthPill href="/login">{t('auth.register.backToSignIn')}</AuthPill>
          </View>
        ) : null,
      ]}
    </AuthScaffold>
  )
}
