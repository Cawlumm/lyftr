import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { uiMessage, useTranslation, type UiMessage } from '@lyftr/shared'
import { backupFiles } from '../../lib/backupFiles'
import { useAuthStore } from '../../lib/lyftr'
import { takeConnectWish } from '../../lib/connectWish'
import { preloadFirstStepArt } from '../onboarding/preloadSteps'
import { AuthError } from '../authui'
import { useLoadBackup } from '../backup/useLoadBackup'
import { Button } from '../ui/Button'
import { ConfirmSheet } from '../ui/ConfirmSheet'
import { ArrowRight } from '../ui/icons'
import { useDemoSignIn } from './DemoButton'
import { startFailure } from './startFailure'
import { WelcomeBackSheet } from './WelcomeBackSheet'

// Welcome's two ways on when the person's data can live on the phone: begin at once, with no account
// and no server, or come back to what they had. On a build with no hosted service; with one it is
// AccountEntry.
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

  // A database nothing can read: a file can take its place, or a new start. One that did not open
  // for another reason (no room, a newer app's, a wait that ran out) only gets another try.
  const failed = phoneFailed || failure?.key === 'auth.welcome.couldNotOpen'
  const [trouble, setTrouble] = useState<string | null>(null)
  useEffect(() => {
    if (failed) void backupFiles?.trouble().then(setTrouble).catch(() => {})
  }, [failed])
  const broken = failed && trouble === 'unreadable'
  const files = useLoadBackup({ broken })
  const wantsFile = useRef(false)
  const [startingAgain, setStartingAgain] = useState(false)
  const restart = useRef(false)
  const afresh = () => {
    if (!restart.current) return
    restart.current = false
    void once(backupFiles!.startAgain)
  }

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
  const busy = starting || demo.busy || files.busy
  const shown = files.failure ? t(files.failure) : failure ? uiMessage(failure) : phoneFailed ? t(trouble === 'full' ? 'auth.welcome.noRoom' : 'auth.welcome.couldNotOpen') : null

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
      {broken ? (
        <>
          <View testID="broken-load" collapsable={false}>
            <Button variant="ghost" size="pill" title={t('auth.back.backup')} disabled={busy} onPress={() => { void files.start() }} />
          </View>
          <View testID="broken-start-again" collapsable={false}>
            <Button variant="ghost" size="pill" title={t('backup.startAgain')} disabled={busy} onPress={() => setStartingAgain(true)} />
          </View>
        </>
      ) : null}
      <Button variant="ghost" size="pill" title={t('auth.welcome.usedBefore')} disabled={busy} onPress={() => setOpen(true)} />
      {files.sheet}
      <ConfirmSheet
        open={startingAgain}
        destructive
        title={t('backup.startAgainTitle')}
        message={t('backup.startAgainMessage')}
        confirmLabel={t('backup.startAgain')}
        confirmTestID="broken-start-again-confirm"
        cancelLabel={t('common.cancel')}
        onConfirm={() => { restart.current = true; setStartingAgain(false) }}
        onCancel={() => setStartingAgain(false)}
        onClosed={afresh}
      />
      <WelcomeBackSheet
        open={open}
        onClose={() => setOpen(false)}
        // The picker opens once the sheet has gone: one opened over it is lost on an iPhone.
        onClosed={() => { if (wantsFile.current) { wantsFile.current = false; void files.start() } }}
        onFile={() => { wantsFile.current = true; setOpen(false) }}
        onServer={() => { setOpen(false); onServer() }}
        onSample={() => { setOpen(false); demo.press() }}
      />
    </View>
  )
}
