import { useRef, useState, type ReactNode } from 'react'
import { apiErrorCode, termsLinks, useTranslation, type SocialProof, type SocialProvider, type SocialSignInRequest } from '@lyftr/shared'
import { useHostedInfo } from '../../lib/hostedAccount'
import { phoneAccount } from '../../lib/phoneAccount'
import { askProvider } from '../../lib/socialSignIn'
import { ConsentBox } from '../auth/ConsentBox'
import { askHostedAgain as askAgain, useInviteAsked } from '../auth/useInviteAsked'
import { useHardwareBack } from '../onboarding/useHardwareBack'
import { AppText, FormField, PasswordField } from '../ui'
import { AccountForm as Form } from './AccountForm'
import { ProviderButton, useProviders } from './SocialButtons'
import { useAccountWays, useEnter, Way } from './useAccountForm'

type Extra = Pick<SocialSignInRequest, 'consent' | 'invite_code' | 'password'>

/** What the server asks for before a provider's sign-in opens an account. */
type Step = { proof: SocialProof; email: string } & (
  /** `invite`: refused for the invite code, which /info may not have said is asked for. */
  | { ask: 'new'; invite?: boolean }
  | { ask: 'password' }
  /** The address has an account that only this other provider opens. */
  | { ask: 'other'; other: SocialProvider }
  | { ask: 'mail' }
)

/** Whose address it is, for showing only: the server reads the token for itself. */
export function emailIn(idToken: string): string {
  try {
    const { email } = JSON.parse(atob(idToken.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/')))
    return typeof email === 'string' ? email : ''
  } catch {
    return ''
  }
}

export function stepAfter(error: unknown, proof: SocialProof, can: readonly SocialProvider[]): Step | null {
  const code = apiErrorCode(error)
  const about = { proof, email: emailIn(proof.id_token) }
  if (code === 'CONSENT_REQUIRED' || code === 'INVITE_CODE_INVALID') return { ...about, ask: 'new', ...(code === 'INVITE_CODE_INVALID' && { invite: true }) }
  if (code !== 'SOCIAL_ACCOUNT_EXISTS') return null
  const params = (error as { response?: { data?: { params?: { methods?: unknown } } } }).response?.data?.params
  const methods = Array.isArray(params?.methods) ? params.methods : []
  // Somebody else of this provider is in that account already: its password would not let this one in.
  if (methods.includes('password') && !methods.includes(proof.provider)) return { ...about, ask: 'password' }
  const other = can.find((p) => p !== proof.provider && methods.includes(p))
  return other ? { ...about, ask: 'other', other } : { ...about, ask: 'mail' }
}

// The sign-in that waits for a new password from the mail (ForgotPassword), so that it joins with it.
let waiting: SocialProof | null = null
export const takeWaiting = () => { const it = waiting; waiting = null; return it }

/** The buttons' side of a form: what a press does, and the page that takes the form's place when the
 *  server wants something first. `given` is what the form has already been told. */
export function useSocial(given: Extra = {}) {
  const ways = useAccountWays()
  const can = useProviders()
  const [step, setStep] = useState<Step | null>(null)
  const { enter, form, busy, question } = useEnter()

  // `kept` is a proof the server has seen before. One it has used up, also when its answer never arrived,
  // or that ran out is refused, and then the provider is asked again.
  const send = (provider: SocialProvider, extra: Extra, kept?: Step) => {
    let proof = kept?.proof ?? null
    let answers = extra
    let asked = false
    const ask = async () => { asked = true; return askProvider(provider) }
    enter(async () => {
      proof ??= await ask()
      if (!proof) return null
      for (;;) {
        try {
          return await phoneAccount!.social({ ...proof, ...answers })
        } catch (error) {
          if (!asked && apiErrorCode(error) === 'SOCIAL_SIGN_IN_INVALID') {
            const fresh = await ask()
            if (!fresh) return null
            proof = fresh
            // What was answered was about one address. Somebody else is asked for themselves.
            const same = emailIn(fresh.id_token) === kept!.email
            if (!same) answers = given
            setStep(same ? { ...kept!, proof: fresh } : null)
            continue
          }
          const next = stepAfter(error, proof, can)
          if (!next || (kept && kept.ask === next.ask && kept.email === next.email)) throw error
          // Signing in again is to an account there is.
          if (next.ask === 'new' && ways.inSettings) throw Object.assign(new Error('no such account'), { name: 'OtherAccountError' })
          setStep(next)
          return null
        }
      }
    })
  }
  const press = (provider: SocialProvider) => send(provider, given)

  return {
    press, busy, question, form,
    page: step ? (
      <SocialStep
        key={`${step.ask} ${step.email}`}
        step={step} given={given} busy={busy} form={form}
        send={(extra) => send(step.proof.provider, extra, step)}
        press={(provider) => { setStep(null); press(provider) }}
        onBack={() => { form.clear(); setStep(null) }}
        question={question}
      />
    ) : null,
  }
}

function SocialStep({ step, given, busy, form, send, press, onBack, question }: {
  step: Step
  given: Extra
  busy: boolean
  form: ReturnType<typeof useEnter>['form']
  send: (extra: Extra) => void
  press: (provider: SocialProvider) => void
  onBack: () => void
  question: ReactNode
}) {
  const { t } = useTranslation()
  const ways = useAccountWays()
  const info = useHostedInfo()
  const terms = termsLinks(info)
  const { asked: asksInvite } = useInviteAsked(info, step.ask === 'new' && step.invite ? 'INVITE_CODE_INVALID' : form.code, askAgain)
  const [consent, setConsent] = useState(!!given.consent)
  const [invite, setInvite] = useState(given.invite_code ?? '')
  const [password, setPassword] = useState('')
  const [missing, setMissing] = useState(false)
  const sent = useRef(false)
  useHardwareBack(busy ? undefined : onBack)
  const provider = t(`account.social.names.${step.proof.provider}`)
  const email = step.email || t('account.social.thisAddress')
  const toMail = () => { waiting = step.proof; ways.open('/forgot', step.email, true) }
  const typed = <T,>(set: (v: T) => void) => (v: T) => { form.clear(); setMissing(false); set(v) }

  if (step.ask === 'new') {
    const badInvite = form.code === 'INVITE_CODE_INVALID'
    return (
      <Form
        title={t('account.social.newTitle')}
        subtitle={t('account.social.newSub', { email })}
        onBack={onBack}
        error={missing ? t('errors.api.codes.CONSENT_REQUIRED') : badInvite ? null : form.said}
        primary={{
          label: t('auth.register.submit'), busyLabel: t('account.create.busy'), busy,
          onPress: () => {
            if (terms && !consent) return setMissing(true)
            sent.current = true
            send({ consent: terms ? consent : undefined, invite_code: asksInvite ? invite.trim() : undefined })
          },
          disabled: asksInvite && !invite.trim(),
        }}
      >
        {asksInvite ? (
          <FormField
            label={t('auth.field.inviteCode')} value={invite} onChangeText={typed(setInvite)} required autoCapitalize="none" autoCorrect={false} autoComplete="off"
            error={badInvite && sent.current ? form.said : null}
          />
        ) : null}
        {terms ? <ConsentBox terms={terms} checked={consent} onChange={typed(setConsent)} /> : null}
        {question}
      </Form>
    )
  }
  if (step.ask === 'password') {
    const wrong = form.code === 'INVALID_CREDENTIALS'
    return (
      <Form
        title={t('account.social.joinTitle')}
        subtitle={t('account.social.joinSub', { email, provider })}
        onBack={onBack}
        error={wrong ? null : form.said}
        primary={{ label: t('account.social.join'), busyLabel: t('account.signIn.busy'), busy, disabled: !password, onPress: () => send({ password }) }}
        ways={info?.password_reset ? <Way title={t('account.forgot.link')} onPress={toMail} disabled={busy} /> : null}
      >
        <PasswordField id="account-join-password" label={t('auth.field.password')} value={password} onChangeText={typed(setPassword)} textContentType="password" error={wrong ? form.said : null} />
        {question}
      </Form>
    )
  }
  const link = info?.password_reset === 'link'
  const mail = info?.password_reset ? { label: t(link ? 'account.forgot.sendLink' : 'account.forgot.send'), onPress: toMail } : null
  if (step.ask === 'other') {
    return (
      <Form
        title={t('account.social.joinTitle')}
        subtitle={t('account.social.otherSub', { email, provider: t(`account.social.names.${step.other}`) })}
        onBack={onBack}
        error={form.said}
        instead={<ProviderButton provider={step.other} onPress={() => press(step.other)} />}
        ways={mail ? <Way title={mail.label} onPress={mail.onPress} disabled={busy} /> : null}
      >
        {question}
      </Form>
    )
  }
  return (
    <Form title={t('account.social.joinTitle')} subtitle={t(link ? 'account.social.linkSub' : 'account.social.mailSub', { email, provider })} onBack={onBack} error={form.said} primary={mail ?? undefined}>
      {mail ? null : <AppText variant="body" color="secondary">{t('account.social.noMail')}</AppText>}
      {question}
    </Form>
  )
}
