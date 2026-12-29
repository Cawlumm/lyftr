import { useRef, useState } from 'react'
import type { TextInputInstance } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import {
  lengthRuleLabel, newPasswordRules, registrationOpen, resetCodeOf, termsLinks, useTranslation, type SocialProvider,
} from '@lyftr/shared'
import { looksLikeEmail } from '../../lib/emailShape'
import { forgotPassword, resetPassword, useHostedInfo } from '../../lib/hostedAccount'
import { phoneAccount } from '../../lib/phoneAccount'
import { useAuthStore } from '../../lib/lyftr'
import { askable, askProvider } from '../../lib/socialSignIn'
import { ConsentBox } from '../auth/ConsentBox'
import { askHostedAgain as askAgain, useInviteAsked } from '../auth/useInviteAsked'
import { useHardwareBack } from '../onboarding/useHardwareBack'
import { AppText, FormField, PasswordField, PasswordRule } from '../ui'
import { AccountForm as Form } from './AccountForm'
import { AccountState } from './AccountState'
import { EmailField } from './EmailField'
import { SocialButtons } from './SocialButtons'
import { useAccountWays, useAsk, useEnter, Way } from './useAccountForm'
import { takeWaiting, useSocial } from './useSocial'

export function SignIn() {
  const { t } = useTranslation()
  const ways = useAccountWays()
  const info = useHostedInfo()
  const ended = phoneAccount!.use((s) => s.session === 'ended')
  const held = phoneAccount!.use((s) => s.email)
  // There is something here that is no account's copy yet.
  const adds = useAuthStore((s) => s.phoneData)
  const [email, setEmail] = useState(ways.given || held || '')
  const [password, setPassword] = useState('')
  const [wrong, setWrong] = useState<'email' | 'password' | null>(null)
  const { enter, form, busy: entering, question } = useEnter()
  const social = useSocial()
  const busy = entering || social.busy

  const typed = (set: (v: string) => void) => (v: string) => { form.clear(); social.form.clear(); setWrong(null); set(v) }
  const submit = () => {
    if (!looksLikeEmail(email)) return setWrong('email')
    if (!password) return setWrong('password')
    setWrong(null)
    social.form.clear()
    enter(() => phoneAccount!.signIn(email.trim(), password))
  }
  const refused = form.code === 'INVALID_CREDENTIALS'

  if (social.page) return social.page

  return (
    <Form
      title={t(ended ? 'account.signIn.again' : 'auth.login.heading')}
      subtitle={t(ended ? 'account.signIn.againSub' : adds ? 'account.signIn.addsSub' : 'account.signIn.sub')}
      error={refused ? null : form.said ?? social.form.said}
      primary={{ label: t('auth.login.submit'), busyLabel: t('account.signIn.busy'), onPress: submit, busy: entering, disabled: social.busy }}
      social={<SocialButtons busy={busy} onPress={(p) => { form.clear(); social.press(p) }} />}
      ways={ways.inSettings ? null : <Way before={t('auth.login.newHere')} title={t('auth.login.createAccountLink')} onPress={() => ways.swap('/create', email)} disabled={busy} />}
    >
      <EmailField value={email} onChangeText={typed(setEmail)} error={wrong === 'email' ? t('auth.validation.emailInvalid') : null} />
      <PasswordField
        id="account-password" label={t('auth.field.password')} value={password} onChangeText={typed(setPassword)} textContentType="password"
        error={wrong === 'password' ? t('auth.validation.passwordRequired') : refused ? form.said : null}
      />
      {info?.password_reset ? <Way title={t('account.forgot.link')} onPress={() => ways.open('/forgot', email)} disabled={busy} /> : null}
      {question}
      {social.question}
    </Form>
  )
}

export function CreateAccount() {
  const { t } = useTranslation()
  const ways = useAccountWays()
  const info = useHostedInfo()
  const [email, setEmail] = useState(ways.given)
  const [password, setPassword] = useState('')
  const [invite, setInvite] = useState('')
  const [consent, setConsent] = useState(false)
  const [wrong, setWrong] = useState<'email' | 'invite' | 'consent' | null>(null)
  const terms = termsLinks(info)
  const adds = useAuthStore((s) => s.phoneData)
  // Made once: when only what follows failed, the next try signs in to it.
  const made = useRef('')
  const emailBox = useRef<TextInputInstance>(null)
  const passwordBox = useRef<TextInputInstance>(null)
  const { enter, form, busy: entering, question } = useEnter()
  const { asked: asksInvite } = useInviteAsked(info, form.code, askAgain)
  const social = useSocial({ consent: terms ? consent : undefined, invite_code: asksInvite ? invite.trim() || undefined : undefined })
  const busy = entering || social.busy
  const create = async () => {
    const address = email.trim()
    if (made.current === address) return phoneAccount!.signIn(address, password)
    const whole = await phoneAccount!.register(address, password, {
      inviteCode: asksInvite ? invite.trim() : undefined,
      consent: terms ? consent : undefined,
    })
    made.current = address
    return whole
  }

  // The eye shows what was typed, so it is not asked for twice.
  const rules = newPasswordRules({ password, confirm: password })
  const typed = <T,>(set: (v: T) => void) => (v: T) => { form.clear(); social.form.clear(); setWrong(null); set(v) }
  const submit = () => {
    if (!looksLikeEmail(email)) { emailBox.current?.focus(); return setWrong('email') }
    if (!rules.ready) return passwordBox.current?.focus()
    if (asksInvite && !invite.trim()) return setWrong('invite')
    if (terms && !consent) return setWrong('consent')
    setWrong(null)
    social.form.clear()
    enter(create)
  }
  // The tick is asked for before the provider opens: Apple's token signs in once, so a refusal for
  // it costs a second sheet.
  const withProvider = (provider: SocialProvider) => {
    form.clear()
    if (terms && !consent) { social.form.clear(); return setWrong('consent') }
    setWrong(null)
    social.press(provider)
  }
  const taken = form.code === 'EMAIL_TAKEN'
  const badInvite = form.code === 'INVITE_CODE_INVALID'
  const signIn = <Way before={t('auth.register.haveAccountShort')} title={t('auth.register.signInLink')} onPress={() => ways.swap('/sign-in', email)} disabled={busy} />

  if (social.page) return social.page
  if (!registrationOpen(info)) {
    return (
      <Form title={t('auth.register.heading')} subtitle={t('account.create.closed')} primary={{ label: t('auth.register.signInLink'), onPress: () => ways.swap('/sign-in', email) }} />
    )
  }
  return (
    <Form
      title={t('auth.register.heading')}
      subtitle={t(adds ? 'account.create.addsSub' : 'account.create.sub')}
      error={wrong === 'consent' ? t('errors.api.codes.CONSENT_REQUIRED') : taken || badInvite ? null : form.said ?? social.form.said}
      primary={{ label: t('auth.register.submit'), busyLabel: t('account.create.busy'), onPress: submit, busy: entering, disabled: social.busy }}
      social={<SocialButtons busy={busy} onPress={withProvider} />}
      ways={signIn}
    >
      <EmailField ref={emailBox} value={email} onChangeText={typed(setEmail)} error={wrong === 'email' ? t('auth.validation.emailInvalid') : taken ? form.said : null} />
      <PasswordField ref={passwordBox} id="account-new-password" label={t('auth.field.password')} value={password} onChangeText={typed(setPassword)} textContentType="newPassword">
        <PasswordRule state={rules.length}>{lengthRuleLabel(password)}</PasswordRule>
      </PasswordField>
      {asksInvite ? (
        <FormField
          label={t('auth.field.inviteCode')} value={invite} onChangeText={typed(setInvite)} required autoCapitalize="none" autoCorrect={false} autoComplete="off"
          error={wrong === 'invite' ? t('auth.validation.inviteRequired') : badInvite ? form.said : null}
        />
      ) : null}
      {terms ? <ConsentBox terms={terms} checked={consent} onChange={typed(setConsent)} /> : null}
      {question}
      {social.question}
    </Form>
  )
}

export function ForgotPassword() {
  const { t } = useTranslation()
  const ways = useAccountWays()
  // The server's mail holds a link to its own page: no code is typed here.
  const link = useHostedInfo()?.password_reset === 'link'
  const [email, setEmail] = useState(ways.given)
  const [asked, setAsked] = useState(false)
  const [again, setAgain] = useState(false)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [wrongEmail, setWrongEmail] = useState(false)
  // The code works once: after that only the sign-in is tried again.
  const [reset, setReset] = useState(false)
  const mail = useAsk()
  const codeBox = useRef<TextInputInstance>(null)
  const newBox = useRef<TextInputInstance>(null)
  const spent = useRef(false)
  // A provider's sign-in that led here is joined to the account with the new password.
  const joins = useRef(ways.joins ? takeWaiting() : null)
  const { enter, form, busy, question } = useEnter()
  const save = async () => {
    if (!spent.current) await resetPassword({ email: email.trim(), code: resetCodeOf(code), new_password: password })
    spent.current = true
    setReset(true)
    const signIn = () => phoneAccount!.signIn(email.trim(), password)
    if (!joins.current) return signIn()
    // It runs out after a while. The password is good all the same.
    return phoneAccount!.social({ ...joins.current, password }).catch((error) => {
      if (!(error as { response?: unknown }).response) throw error
      joins.current = null
      return signIn()
    })
  }
  const rules = newPasswordRules({ password, confirm: password })
  const typed = (set: (v: string) => void) => (v: string) => { form.clear(); mail.clear(); setWrongEmail(false); set(v) }

  const toEmail = () => { form.clear(); mail.clear(); setAsked(false) }
  useHardwareBack(asked && !busy ? toEmail : undefined)

  const have = (then: () => void) => () => (looksLikeEmail(email) ? then() : setWrongEmail(true))
  const send = () => mail.run(async () => {
    await forgotPassword(email.trim())
    setAgain(asked)
    setAsked(true)
  })

  if (!asked) {
    return (
      <Form
        title={t('account.forgot.title')}
        subtitle={t(link ? 'account.forgot.linkSub' : 'account.forgot.sub')}
        error={mail.said}
        primary={{ label: t(link ? 'account.forgot.sendLink' : 'account.forgot.send'), busyLabel: t('account.forgot.sending'), onPress: have(() => { void send() }), busy: mail.busy }}
        ways={link ? undefined : <Way title={t('account.forgot.haveCode')} onPress={have(() => { mail.clear(); setAsked(true) })} disabled={mail.busy} />}
      >
        <EmailField value={email} onChangeText={typed(setEmail)} error={wrongEmail ? t('auth.validation.emailInvalid') : null} />
      </Form>
    )
  }
  if (link) {
    // In Settings the account page says what comes next: the reset ends this session too.
    return (
      <Form
        title={t('account.forgot.linkTitle')}
        subtitle={t('account.forgot.linkSent', { email: email.trim() })}
        onBack={toEmail}
        error={mail.said}
        hint={again ? t('account.forgot.linkSentAgain') : null}
        primary={{ label: t(ways.inSettings ? 'common.done' : 'auth.login.submit'), onPress: () => (ways.inSettings ? router.dismissTo('/settings/account') : ways.swap('/sign-in', email)), disabled: mail.busy }}
        ways={<Way title={t('account.forgot.linkAgain')} onPress={() => { void send() }} disabled={mail.busy} />}
      />
    )
  }
  const badCode = form.code === 'RESET_CODE_INVALID'
  return (
    <Form
      title={t('account.forgot.codeTitle')}
      subtitle={t('account.forgot.codeSub', { email: email.trim() })}
      onBack={toEmail}
      error={badCode ? null : form.said ?? mail.said}
      hint={again ? t('account.forgot.sentAgain') : null}
      primary={{ label: t('account.forgot.submit'), busyLabel: t('account.signIn.busy'), onPress: () => {
        if (resetCodeOf(code).length < 6) return codeBox.current?.focus()
        if (!rules.ready) return newBox.current?.focus()
        enter(save)
      }, busy }}
      ways={<Way title={t('account.forgot.again')} onPress={() => { form.clear(); void send() }} disabled={busy || mail.busy} />}
    >
      <FormField
        ref={codeBox}
        label={t('account.forgot.code')}
        value={code}
        onChangeText={typed(setCode)}
        error={badCode ? form.said : null}
        required
        editable={!reset}
        placeholder={t('account.forgot.codeShape')}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
      />
      <PasswordField ref={newBox} id="account-new-password" label={t('settings.account.password.new')} value={password} onChangeText={typed(setPassword)} textContentType="newPassword">
        <PasswordRule state={rules.length}>{lengthRuleLabel(password)}</PasswordRule>
      </PasswordField>
      {question}
    </Form>
  )
}

/** Settings, Account. */
export function Account() {
  return <AccountState />
}

/** Settings, Account: a first password for somebody who came with a provider. */
export function SetPassword() {
  const { t } = useTranslation()
  const asked = useLocalSearchParams<{ with?: string }>().with
  const proof = askable.find((p) => p === asked)
  const email = phoneAccount!.use((s) => s.email) ?? ''
  const info = useHostedInfo()
  const link = info?.password_reset === 'link'
  const [password, setPassword] = useState('')
  const form = useAsk()
  const rules = newPasswordRules({ password, confirm: password })
  const passwordBox = useRef<TextInputInstance>(null)
  const save = () => form.run(async () => {
    const social = await askProvider(proof!)
    if (!social) return
    await phoneAccount!.setPassword(password, { social })
    router.dismissTo('/settings/account')
  })
  if (!proof) {
    // Without mail there is nothing to offer: the page of a forgotten password would ask for a code that never comes.
    if (info && !info.password_reset) return <Form title={t('account.setPassword.title')} subtitle={t('account.social.noMail')} />
    return (
      <Form title={t('account.setPassword.title')} subtitle={t(link ? 'account.setPassword.mailLinkSub' : 'account.setPassword.mailSub')} primary={{ label: t(link ? 'account.forgot.sendLink' : 'account.forgot.send'), onPress: () => router.replace({ pathname: '/settings/account/forgot', params: { email } }) }} />
    )
  }
  return (
    <Form
      title={t('account.setPassword.title')}
      subtitle={t('account.setPassword.sub', { provider: t(`account.social.names.${proof}`) })}
      error={form.said}
      primary={{ label: t('account.setPassword.submit', { provider: t(`account.social.names.${proof}`) }), onPress: () => { if (rules.ready) void save(); else passwordBox.current?.focus() }, busy: form.busy }}
    >
      <PasswordField ref={passwordBox} id="account-first-password" label={t('settings.account.password.new')} value={password} onChangeText={(v) => { form.clear(); setPassword(v) }} textContentType="newPassword">
        <PasswordRule state={rules.length}>{lengthRuleLabel(password)}</PasswordRule>
      </PasswordField>
    </Form>
  )
}
