import { useState } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { backupFiles } from '../../lib/backupFiles'
import { useWorkoutSession } from '../../lib/lyftr'
import { AppText, Button, Card } from '../ui'
import { useBackupDue } from './useBackupDue'

// A quiet card under Home's lines, never a pop-up, and not while a workout runs. When it is due is
// the phone's own rule (phone/client.ts).
export function BackupReminder() {
  const { t } = useTranslation()
  const training = useWorkoutSession((s) => !!s.session)
  // Asked again on every return: a file may have been saved meanwhile.
  const due = useBackupDue(true)
  const [put, setPut] = useState(false)

  if (!due || put || training) return null
  const notNow = () => {
    setPut(true)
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
