import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { Linking, Platform, Text, View } from 'react-native'
import { AuthScaffold } from '../AuthScaffold'
import { Checkbox, PasswordRule, linkProps } from '../ui'
import { AuthField, AuthError, AuthLink, AuthPill, Footer } from '../authui'
import { Button } from '../ui/Button'
import { ArrowRight } from '../ui/icons'
import {
  apiErrorCode, inviteRequired, needsOwnServerUrl, registrationOpen, termsLinks, lengthRuleLabel, matchRuleLabel,
  newPasswordRules, uiMessage, useTranslation, type UiMessage,
} from '@lyftr/shared'
import { refreshServerInfo, useAuthStore, useServerInfo, useServerStore } from '../../lib/lyftr'
import { ServerChoice } from './ServerChoice'
import { ServerDisclosure, useServerFirst } from './ServerDisclosure'
import { preloadOnboarding } from '../../lib/preloadRoutes'
import { preloadFirstStepArt } from '../onboarding/preloadSteps'
import { useClearAuthErrorOnFocus } from '../../lib/useClearAuthErrorOnFocus'
import { useTheme } from '../../theme/useTheme'

// Same intent as the web's <input type=email required>: a lightweight shape check,
// not RFC validation — the server has the final say.
const EMAIL_RE = /^\S+@\S+\.\S+$/

// A marker the translated sentence carries in place of each link, so a language may put the
// two words wherever its grammar wants them.
const MARK = '\u0001'

// react-native-web renders the anchor from href; these make it open beside the app.
const WEB_LINK_ATTRS = (Platform.OS === 'web' ? { hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' } } : {}) as object

function openOutside(url: string) {
  if (Platform.OS === 'web') window.open(url, '_blank', 'noopener,noreferrer')
  else Linking.openURL(url).catch(() => {})
}

// Sentence links, so WCAG 2.5.8's inline exemption applies: no touchPad, which would overlap the
// neighbouring words. e2e/touch-targets.spec.ts would need an exemption if /register with terms
// is ever scanned.
function ExternalLink({ url, children }: { url: string; children: ReactNode }) {
  const { accent } = useTheme()
  const press = linkProps(url, () => openOutside(url))
  return (
    <Text
      {...press}
      accessibilityRole="link"
      onPress={(e) => {
        // The sentence beside the box toggles it; a link must only open its page.
        ;(e as { stopPropagation?: () => void })?.stopPropagation?.()
        press.onPress(e)
      }}
      {...WEB_LINK_ATTRS}
      style={{ color: accent, textDecorationLine: 'underline', fontFamily: 'PlusJakartaSans_800ExtraBold' }}
    >
      {children}
    </Text>
  )
}

export function RegisterScreen() {
  const { t } = useTranslation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [consent, setConsent] = useState(false)
  // /info is cached per server URL and can be older than the server's settings. Refused for an
  // invite the form never asked for, the field is shown at once, without waiting on the re-probe
  // that follows, which may fail.
  const [inviteRefused, setInviteRefused] = useState(false)
  // Only the email check lands here now — the password rules render under their own
  // fields as the user types (see below), so this holds the one error that has nowhere
  // else to go, plus whatever the server says.
  const [localError, setLocalError] = useState<UiMessage | null>(null)
  const register = useAuthStore((s) => s.register)
  // Still busy once signed in: this screen stays up until the app knows where to go next.
  const loading = useAuthStore((s) => s.isLoading || s.isAuthenticated)
  const error = useAuthStore((s) => s.error)
  const clearError = useAuthStore((s) => s.clearError)
  useClearAuthErrorOnFocus(setLocalError)
  const { colors } = useTheme()
  const info = useServerInfo()
  useEffect(() => {
    preloadOnboarding()
    preloadFirstStepArt()
  }, [])

  const askInvite = inviteRequired(info) || inviteRefused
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
    setPassword('')
    setPasswordConfirm('')
    setInviteCode('')
    setInviteRefused(false)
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
    if (!EMAIL_RE.test(email.trim())) { setLocalError({ key: 'auth.validation.emailInvalid' }); return }
    // Backstop — the button is disabled until the password rules pass; they show their own
    // state under the fields, so that button explains itself.
    if (!rules.ready) return
    // A missing invite code or agreement has no such line, and a dead button with no reason is
    // a dead end (and unreachable by a screen reader). The button stays live and says what is
    // missing, right above itself.
    if (askInvite && inviteCode.trim() === '') { setLocalError({ key: 'auth.validation.inviteRequired' }); return }
    if (terms && !consent) { setLocalError({ key: 'errors.api.codes.CONSENT_REQUIRED' }); return }
    setLocalError(null)
    try {
      await register(email.trim(), password, {
        inviteCode: askInvite ? inviteCode.trim() : undefined,
        consent: terms ? consent : undefined,
      })
    } catch (err) {
      const code = apiErrorCode(err)
      if (code === 'INVITE_CODE_INVALID' && !inviteRequired(info)) setInviteRefused(true)
      // The refusal is the truth and /info was out of date: ask again so the control, with its
      // real links, appears under the error. If the probe fails the sentence still stands.
      if ((code === 'CONSENT_REQUIRED' && !terms) || (code === 'INVITE_CODE_INVALID' && !inviteRequired(info))) {
        void refreshServerInfo()
      }
    }
  }

  const shownError = localError || error
  // What is wrong with one field is said under it; the rest above the button.
  const serverCode = !localError && error ? apiErrorCode(error.cause) : undefined
  const said = shownError ? uiMessage(shownError) : null
  const emailError = localError?.key === 'auth.validation.emailInvalid' || serverCode === 'EMAIL_TAKEN' ? said : null
  const inviteError = askInvite && (localError?.key === 'auth.validation.inviteRequired' || serverCode === 'INVITE_CODE_INVALID') ? said : null

  // A closed server explains itself instead of letting someone fill in three fields and
  // meet a 403 on submit. The server choice stays: they may just be pointed at the wrong server.
  // Until a server is saved, what /info says is the cloud's, not theirs: the URL step comes first.
  const closed = !urlStep && !registrationOpen(info)
  // One element with one key, whatever is drawn around it: what Connect found out is in it.
  const server = (
    <ServerDisclosure key="server">
      <ServerChoice locked={loading} onChange={() => { clearError(); setLocalError(null); setPassword(''); setPasswordConfirm('') }} />
    </ServerDisclosure>
  )

  const consentParts = terms
    ? t('auth.register.consent', { terms: `${MARK}terms${MARK}`, privacy: `${MARK}privacy${MARK}` }).split(MARK)
    : []
  const consentPlain = terms
    ? t('auth.register.consent', { terms: t('auth.register.termsLink'), privacy: t('auth.register.privacyLink') })
    : ''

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
              autoComplete={Platform.OS === 'web' ? 'new-password' : undefined}
            />
            <View className="gap-1.5 mt-2">
              <PasswordRule state={rules.length}>{lengthRuleLabel(password)}</PasswordRule>
            </View>
            <AuthField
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
                <Checkbox checked={consent} onChange={(v) => { clearError(); setLocalError(null); setConsent(v) }} accessibilityLabel={consentPlain}>
                  {consentParts.map((part, i) =>
                    i % 2 === 0 ? part
                      : part === 'terms' ? <ExternalLink key={i} url={terms.terms}>{t('auth.register.termsLink')}</ExternalLink>
                        : <ExternalLink key={i} url={terms.privacy}>{t('auth.register.privacyLink')}</ExternalLink>,
                  )}
                </Checkbox>
              </View>
            ) : null}
            {said && !emailError && !inviteError ? <AuthError message={said} /> : null}
            <View style={{ marginTop: 26 }}>
              <Button size="pill" title={t('auth.register.submit')} onPress={submit} loading={loading} loadingTitle={t('auth.register.submit')} disabled={!rules.ready} trailingIcon={ArrowRight} />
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
