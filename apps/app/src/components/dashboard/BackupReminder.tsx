import { useCallback, useState } from 'react'
import { View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { backupFiles } from '../../lib/backupFiles'
import { useWorkoutSession } from '../../lib/lyftr'
import { AppText, Button, Card } from '../ui'

// A quiet card under Home's lines, never a pop-up, and not while a workout runs. When it is due is
// the phone's own rule (phone/client.ts).
export function BackupReminder() {
  const { t } = useTranslation()
  const training = useWorkoutSession((s) => !!s.session)
  const [due, setDue] = useState(false)

  // Asked again on every return: a file may have been saved meanwhile.
  useFocusEffect(useCallback(() => {
    let gone = false
    backupFiles?.due().then((yes) => { if (!gone) setDue(yes) }).catch(() => {})
    return () => { gone = true }
  }, []))

  if (!due || training) return null
  const notNow = () => {
    setDue(false)
    backupFiles!.later().catch(() => {})
  }
  return (
    <Card className="mt-4">
      <AppText variant="bodySemibold">{t('home.backup.title')}</AppText>
      <AppText variant="caption" color="secondary" className="mt-1">{t('home.backup.text')}</AppText>
      <View className="mt-3 flex-row flex-wrap items-center gap-2">
        <Button variant="secondary" title={t('home.backup.save')} onPress={() => router.navigate('/settings/backup')} />
        <Button variant="ghost" title={t('home.backup.later')} onPress={notNow} />
      </View>
    </Card>
  )
}
