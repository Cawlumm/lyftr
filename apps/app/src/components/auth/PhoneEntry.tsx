import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { uiMessage, useTranslation, type UiMessage } from '@lyftr/shared'
import { useAuthStore } from '../../lib/lyftr'
import { takeConnectWish } from '../../lib/connectWish'
import { preloadFirstStepArt } from '../onboarding/preloadSteps'
import { AuthError } from '../authui'
import { Button } from '../ui/Button'
import { ArrowRight } from '../ui/icons'
import { useDemoSignIn } from './DemoButton'
import { startFailure } from './startFailure'
import { WelcomeBackSheet } from './WelcomeBackSheet'

// Welcome's two ways on when the person's data can live on the phone: begin at once, with no account
// and no server, or come back to what they had.
export function PhoneEntry({ onServer }: { /** Opens the sign-in, pressed on the sheet's server row. */ onServer: () => void }) {
  const { t } = useTranslation()
  const enterPhone = useAuthStore((s) => s.enterPhone)
  const hydrate = useAuthStore((s) => s.hydrate)
  const login = useAuthStore((s) => s.login)
  const phoneData = useAuthStore((s) => s.phoneData)
  const phoneFailed = useAuthStore((s) => s.phoneFailed)
  const [open, setOpen] = useState(false)
  const [starting, setStarting] = useState(false)
  const [failure, setFailure] = useState<UiMessage | null>(null)
  const inFlight = useRef(false)
  const demo = useDemoSignIn(login, setFailure)

  // Settings sends someone here who wants their own server: the ways back are open for them. The
  // sign-in itself takes their own press (authNavigation.guard.test.ts).
  useEffect(() => {
    if (takeConnectWish()) setOpen(true)
  }, [])
  useEffect(preloadFirstStepArt, [])

  const once = async (run: () => Promise<void>) => {
    if (inFlight.current) return
    inFlight.current = true
    setStarting(true)
    setFailure(null)
    try {
      await run()
    } catch (cause) {
      setFailure(startFailure(cause))
    } finally {
      inFlight.current = false
      setStarting(false)
    }
  }
  const busy = starting || demo.busy
  const shown = failure ? uiMessage(failure) : phoneFailed ? t('auth.welcome.couldNotOpen') : null

  return (
    <View className="gap-1">
      {shown ? <View className="pb-2"><AuthError message={shown} /></View> : null}
      <Button
        size="pill"
        title={phoneFailed ? t('common.tryAgain') : phoneData ? t('auth.welcome.goOn') : t('auth.welcome.getStarted')}
        trailingIcon={phoneFailed ? undefined : ArrowRight}
        loading={busy}
        loadingTitle={demo.busy ? t('auth.welcome.openingSample') : undefined}
        onPress={() => { void once(phoneFailed ? hydrate : enterPhone) }}
      />
      <Button variant="ghost" size="pill" title={t('auth.welcome.usedBefore')} disabled={busy} onPress={() => setOpen(true)} />
      <WelcomeBackSheet
        open={open}
        onClose={() => setOpen(false)}
        onServer={() => { setOpen(false); onServer() }}
        onSample={() => { setOpen(false); demo.press() }}
      />
    </View>
  )
}
