import { useEffect, useState } from 'react'
import { AppState, Linking, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { WorkoutActivity } from '../../../modules/workout-activity'
import { AppText, Button } from '../ui'

// Says once, in Settings, that the lock screen cannot show the rest because Live Activities are
// switched off for the app on this iPhone. Drawn only there: an iPhone build with the native half
// in which the person (or iOS) has said no. Everybody else gets nothing, and nobody is asked twice.
export function LockScreenTimerRow() {
  const { t } = useTranslation()
  const read = () => !!WorkoutActivity?.isSupported() && !WorkoutActivity.activitiesEnabled()
  const [off, setOff] = useState(read)
  // Back from iPhone Settings the answer may have changed.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') setOff(read()) })
    return () => sub.remove()
  }, [])
  if (!off) return null
  return (
    <View className="gap-2 border-t border-surface-border py-3">
      <AppText variant="bodySemibold">{t('workouts.activity.offTitle')}</AppText>
      <AppText variant="caption" color="secondary">{t('workouts.activity.offText')}</AppText>
      <Button title={t('workouts.activity.openSettings')} variant="secondary" onPress={() => { void Linking.openSettings() }} />
    </View>
  )
}
