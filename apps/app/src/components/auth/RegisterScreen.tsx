import { useState, type ReactNode } from 'react'
import { Linking, Platform, Text, View } from 'react-native'
import { Link } from 'expo-router'
import { AuthScaffold } from '../AuthScaffold'
import { Checkbox, PasswordRule, linkProps } from '../ui'
import { IconInput, GradientButton, AuthError, ServerRow, Footer } from '../authui'
import {
  apiErrorCode, inviteRequired, registrationOpen, termsLinks, lengthRuleLabel, matchRuleLabel,
  newPasswordRules, uiMessage, useTranslation, type UiMessage,
} from '@lyftr/shared'
import { refreshServerInfo, useAuthStore, useServerInfo } from '../../lib/lyftr'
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
  const loading = useAuthStore((s) => s.isLoading)
  const error = useAuthStore((s) => s.error)
  const clearError = useAuthStore((s) => s.clearError)
  const { accent, colors } = useTheme()
  const info = useServerInfo()

  const askInvite = inviteRequired(info) || inviteRefused
  const terms = termsLinks(info)

  const onChange = (setter: (t: string) => void) => (t: string) => {
    clearError()
    setLocalError(null)
    setter(t)
  }

  // Password rules come from @lyftr/shared, the same call web/src/pages/Register.tsx
  // makes. They used to be two hand-written checks per app, which is how the wording
  // drifted apart; now neither app can accept a password the other refuses.
  const rules = newPasswordRules({ password, confirm: passwordConfirm })
  const ready = rules.ready && (!askInvite || inviteCode.trim() !== '') && (!terms || consent)

  const submit = async () => {
    if (!EMAIL_RE.test(email.trim())) { setLocalError({ key: 'auth.validation.emailInvalid' }); return }
    // Backstop — the button is disabled until the rules pass.
    if (!ready) return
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

  // A closed server explains itself instead of letting someone fill in three fields and
  // meet a 403 on submit. ServerRow stays: they may just be pointed at the wrong server.
  if (!registrationOpen(info)) {
    return (
      <AuthScaffold heading={t('auth.register.closedHeading')} subtitle={t('auth.closed.notice')}>
        <ServerRow />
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
        <Footer>
          <Link href="/login" style={{ color: accent, fontFamily: 'PlusJakartaSans_800ExtraBold', fontSize: 14 }}>
            {t('auth.register.backToSignIn')}
          </Link>
        </Footer>
      </AuthScaffold>
    )
  }

  const consentParts = terms
    ? t('auth.register.consent', { terms: `${MARK}terms${MARK}`, privacy: `${MARK}privacy${MARK}` }).split(MARK)
    : []
  const consentPlain = terms
    ? t('auth.register.consent', { terms: t('auth.register.termsLink'), privacy: t('auth.register.privacyLink') })
    : ''

  return (
    <AuthScaffold heading={t('auth.register.heading')} subtitle={t('auth.register.subtitleNative')}>
      <ServerRow />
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
        autoComplete={Platform.OS === 'web' ? 'new-password' : undefined}
        placeholder="••••••••"
      />
      <View className="gap-1.5 mt-2">
        <PasswordRule state={rules.length}>{lengthRuleLabel(password)}</PasswordRule>
      </View>
      <IconInput
        id="password-confirm"
        label={t('auth.field.confirmPassword')}
        icon="lock"
        password
        value={passwordConfirm}
        onChangeText={onChange(setPasswordConfirm)}
        autoComplete={Platform.OS === 'web' ? 'new-password' : undefined}
        placeholder="••••••••"
        onSubmitEditing={askInvite || terms ? undefined : submit}
      />
      <View className="gap-1.5 mt-2">
        <PasswordRule state={rules.match}>{matchRuleLabel(rules.match)}</PasswordRule>
      </View>
      {askInvite ? (
        <IconInput
          id="invite-code"
          label={t('auth.field.inviteCode')}
          icon="key"
          value={inviteCode}
          onChangeText={onChange(setInviteCode)}
          autoComplete="off"
          onSubmitEditing={terms ? undefined : submit}
        />
      ) : null}
      {terms ? (
        <View style={{ marginTop: 16 }}>
          <Checkbox checked={consent} onChange={(v) => { clearError(); setConsent(v) }} accessibilityLabel={consentPlain}>
            {consentParts.map((part, i) =>
              i % 2 === 0 ? part
                : part === 'terms' ? <ExternalLink key={i} url={terms.terms}>{t('auth.register.termsLink')}</ExternalLink>
                  : <ExternalLink key={i} url={terms.privacy}>{t('auth.register.privacyLink')}</ExternalLink>,
            )}
          </Checkbox>
        </View>
      ) : null}
      {shownError ? <AuthError message={uiMessage(shownError)} /> : null}
      <GradientButton title={t('auth.register.submit')} onPress={submit} loading={loading} disabled={!ready} />
      <Footer>
        <View style={{ flexDirection: 'row', gap: 5 }}>
          <Text style={{ color: colors.txSecondary, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 14 }}>{t('auth.register.haveAccountShort')}</Text>
          <Link href="/login" style={{ color: accent, fontFamily: 'PlusJakartaSans_800ExtraBold', fontSize: 14 }}>
            {t('auth.register.signInLink')}
          </Link>
        </View>
      </Footer>
    </AuthScaffold>
  )
}
