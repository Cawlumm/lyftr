import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { router, type Href } from 'expo-router'
import { useAsyncAction, useTranslation } from '@lyftr/shared'
import { backupFiles } from '../../lib/backupFiles'
import { useNoConnection } from '../../lib/hostedAccount'
import { useAuthStore } from '../../lib/lyftr'
import { preloadFirstStepArt } from '../onboarding/preloadSteps'
import { AppleLeftSheet } from '../account/AppleLeftSheet'
import { AuthError } from '../authui'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { ConfirmSheet } from '../ui/ConfirmSheet'
import { ArrowRight } from '../ui/icons'
import { PRESS } from '../ui/interaction'
import { AppText } from '../ui/Typography'

const open = (href: Href) => () => router.navigate(href)

// Welcome's ways on in the hosted phone app: an account first, a new one or one's own.
export function AccountEntry() {
  const { t } = useTranslation()
  const phoneData = useAuthStore((s) => s.phoneData)
  const failed = useAuthStore((s) => s.phoneFailed)
  const connection = useNoConnection()
  useEffect(preloadFirstStepArt, [])

  // Without a database no account can keep anything here. One nothing can read is put aside for a new
  // one; one that did not open for another reason only gets another try.
  const [trouble, setTrouble] = useState<string | null>(null)
  useEffect(() => {
    if (failed) void backupFiles!.trouble().then(setTrouble).catch(() => {})
  }, [failed])
  const again = useAsyncAction(() => useAuthStore.getState().hydrate(), t('auth.welcome.startFailed'))
  const afresh = useAsyncAction(async () => { await backupFiles!.startAgain(); setAsking(false) }, t('auth.welcome.startFailed'))
  const [asking, setAsking] = useState(false)

  return (
    <View className="gap-1">
      {failed ? (
        <>
          <View className="pb-2"><AuthError message={t(trouble === 'full' ? 'auth.welcome.noRoom' : 'auth.welcome.couldNotOpen')} /></View>
          <Button size="pill" title={t('common.tryAgain')} loading={again.busy} onPress={() => { void again.run() }} />
          {trouble === 'unreadable' ? <Button variant="ghost" size="pill" title={t('backup.startAgain')} onPress={() => setAsking(true)} /> : null}
        </>
      ) : (
        <>
          {connection.none ? <Alert variant="warning" className="mb-3">{t('account.offline')}</Alert> : null}
          {connection.none ? <Button size="pill" title={t('common.tryAgain')} loading={connection.asking} onPress={connection.again} />
            : <Button size="pill" title={t(phoneData ? 'auth.register.heading' : 'auth.welcome.getStarted')} trailingIcon={ArrowRight} onPress={open('/account/create')} />}
          <Button variant="ghost" size="pill" title={t('auth.welcome.haveAccount')} onPress={open('/account/sign-in')} />
        </>
      )}
      <Pressable accessibilityRole="button" onPress={open('/login')} className={`min-h-[44px] items-center justify-center px-4 ${PRESS.control}`}>
        <AppText variant="caption" color="secondary">{t('auth.back.server')}</AppText>
      </Pressable>
      <AppleLeftSheet />
      <ConfirmSheet
        open={asking}
        destructive
        title={t('backup.startAgainTitle')}
        message={t('backup.startAgainMessage')}
        confirmLabel={t('backup.startAgain')}
        cancelLabel={t('common.cancel')}
        busy={afresh.busy}
        error={afresh.error}
        onConfirm={() => { void afresh.run() }}
        onCancel={() => setAsking(false)}
      />
    </View>
  )
}
