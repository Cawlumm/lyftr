import { useCallback, useRef, useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { apiErrorCode, uiMessage, useTranslation, type UiMessage } from '@lyftr/shared'
import { backupFiles } from '../../lib/backupFiles'
import { phoneData, useAuthStore } from '../../lib/lyftr'
import { phoneAccount } from '../../lib/phoneAccount'
import { startFailure } from '../auth/startFailure'
import { AppText, ConfirmSheet } from '../ui'
import { PRESS } from '../ui/interaction'
import { useTheme } from '../../theme/useTheme'

/** The forms stand under Welcome; signing in again and a new password also in Settings. */
export function useAccountWays() {
  const inApp = useAuthStore((s) => s.isAuthenticated)
  // Whoever came from Welcome stays on that side while the app decides where they go.
  const [settings] = useState(inApp)
  const { email: given, joins } = useLocalSearchParams<{ email?: string; joins?: string }>()
  return {
    inSettings: settings,
    /** The address as far as it was typed on the page before. */
    given: typeof given === 'string' ? given : '',
    /** A provider's sign-in waits for the password that is about to be set. */
    joins: joins === '1',
    /** Under Welcome, swaps one form for another, so Back leaves them all. */
    swap: (page: '/sign-in' | '/create', email: string) => router.replace({ pathname: `/account${page}`, params: { email: email.trim() } }),
    /** Over the form, so Back returns to it. */
    open: (page: '/forgot', email: string, joins = false) => router.push({ pathname: `${settings ? '/settings' : ''}/account${page}`, params: { email: email.trim(), ...(joins ? { joins: '1' } : null) } }),
  }
}

/** A line of text that is a way on. */
export function Way({ before, title, onPress, disabled }: { before?: string; title: string; onPress: () => void; disabled?: boolean }) {
  const { accent } = useTheme()
  return (
    <View className="flex-row flex-wrap items-center gap-x-1.5">
      {before ? <AppText variant="body" color="secondary">{before}</AppText> : null}
      <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} className={`min-h-[44px] min-w-[44px] justify-center ${PRESS.control}`}>
        <AppText variant="bodySemibold" style={{ color: accent }}>{title}</AppText>
      </Pressable>
    </View>
  )
}

/** Runs what a form asks for, one at a time, and keeps why it failed. */
export function useAsk() {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<UiMessage | null>(null)
  const running = useRef(false)
  const run = useCallback(async (ask: () => Promise<void>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setFailure(null)
    try {
      await ask()
    } catch (cause) {
      // Without an answer there is no server for the person to look after: it is their connection.
      setFailure((cause as Error | null)?.name === 'PhoneDataError' ? startFailure(cause)
        : (cause as Error | null)?.name === 'SocialSignInError' ? { key: 'account.social.failed' }
        : (cause as { response?: unknown } | null)?.response ? { key: 'account.failed', cause } : { key: 'account.noAnswer' })
    } finally {
      running.current = false
      setBusy(false)
    }
  }, [])
  return {
    busy, run, setFailure,
    clear: useCallback(() => setFailure(null), []),
    code: failure && 'cause' in failure ? apiErrorCode(failure.cause) : null,
    said: failure ? uiMessage(failure) : null,
  }
}

type Ask = () => Promise<boolean | null>

/**
 * Signs in by way of `ask` and goes on into the app. Somebody else's data is never shown or sent: what
 * another account left on this phone is removed first, and asked about when that account has not got
 * all of it. Data that is nobody's yet goes into this account. `ask` answers whether all of the account is
 * here, or null when nobody is signed in and nothing went wrong.
 */
export function useEnter(): { enter: (ask: Ask) => void; form: ReturnType<typeof useAsk>; busy: boolean; question: ReactNode } {
  const { t } = useTranslation()
  const { inSettings } = useAccountWays()
  const form = useAsk()
  /** How many changes of another account are nowhere but here; null: no question. */
  const [others, setOthers] = useState<number | null>(null)
  const [asking, setAsking] = useState(false)
  // From Welcome the form stays up, busy, until the settings say where to go.
  const leaving = useAuthStore((s) => s.isAuthenticated) && !inSettings
  const remove = useRef(false)
  const asked = useRef<Ask>(async () => null)

  const enter = (removing = false) => form.run(async () => {
    if (removing) await backupFiles!.erase()
    const ask = asked.current
    let whole: boolean | null
    try {
      whole = await ask()
    } catch (error) {
      if ((error as Error | null)?.name !== 'OtherAccountError') throw error
      // From Settings it is the person's own data on screen: another account needs a sign-out first,
      // or, where the account may be gone and there is no signing out, a cleared phone.
      if (inSettings) return form.setFailure({ key: phoneAccount!.use.getState().deleting ? 'account.maybeGone.notThisOne' : 'account.notThisOne' })
      const { waiting, refused } = await phoneData!.sync.state()
      if (waiting + refused > 0) { setOthers(waiting + refused); setAsking(true); return }
      await backupFiles!.erase()
      whole = await ask()
    }
    if (whole === null) return
    if (inSettings) return router.dismissTo('/settings/account')
    // Without its data an account would look new, and the questions would make a second plan.
    if (!whole) throw new Error('not all of the account is here')
    await skipKnownQuestions()
    // The guards of the root layout take them on from here.
    await useAuthStore.getState().enterPhone()
  })

  return {
    form,
    busy: form.busy || leaving,
    enter: (ask) => { asked.current = ask; void enter() },
    question: (
      <ConfirmSheet
        open={asking}
        destructive
        title={t('account.other.title')}
        summary={t('account.other.waiting', { count: others ?? 0 })}
        message={t('account.other.message')}
        confirmLabel={t('account.other.confirm')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => { remove.current = true; setAsking(false) }}
        onCancel={() => setAsking(false)}
        onClosed={() => { if (remove.current) { remove.current = false; void enter(true) } }}
      />
    ),
  }
}

// An account with a plan has answered the questions, or has gone past them, on another phone.
async function skipKnownQuestions() {
  const { userAPI, programAPI } = phoneData!.backend({ onHistoryChanged: () => {} })
  const { onboarded_at } = await userAPI.getSettings()
  if (onboarded_at === null && (await programAPI.list())?.length) await userAPI.updateSettings({ onboarding_done: true })
}
