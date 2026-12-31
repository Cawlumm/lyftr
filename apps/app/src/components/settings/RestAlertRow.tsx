import { useState } from 'react'
import { Linking, View } from 'react-native'
import { useTranslation, type RestAlertMode } from '@lyftr/shared'
import { openExactAlarmSettings, restAlertExactDue, restAlertPhone, useAlertPermission, useRestAlert } from '../../lib/restAlert'
import { Button } from '../ui/Button'
import { SegmentedControl } from '../ui/SegmentedControl'
import { AppText } from '../ui/Typography'
import { ExactAlarmSheet } from './ExactAlarmSheet'

// "When a rest ends": what the phone does with the app in the background or the screen locked.
// Only where there is such an alert (Android, or an iPhone build with the native half). With the phone's own
// permission off the choice cannot work, so the row says so and leads to where it is turned on.
export function RestAlertRow() {
  const { t } = useTranslation()
  const { supported, permission, late, refresh } = useAlertPermission()
  const mode = useRestAlert((s) => s.mode)
  const setMode = useRestAlert((s) => s.setMode)
  const [explaining, setExplaining] = useState(false)
  const explain = async () => { if (await restAlertExactDue()) setExplaining(true) }
  if (!supported) return null
  const wanted = mode !== 'off'
  return (
    <View testID="rest-alert" className="gap-2 border-t border-surface-border py-3">
      <View>
        <AppText variant="bodySemibold">{t('settings.workout.restAlert.label')}</AppText>
        <AppText variant="caption" color="secondary">{t('settings.workout.restAlert.description')}</AppText>
      </View>
      <SegmentedControl<RestAlertMode>
        value={mode}
        onChange={(next) => {
          void setMode(next)
          if (mode === 'off' && next !== 'off') void explain()
        }}
        options={[
          { value: 'vibrate', label: t('settings.workout.restAlert.vibrate') },
          { value: 'sound', label: t('settings.workout.restAlert.sound') },
          { value: 'off', label: t('settings.workout.restAlert.off') },
        ]}
      />
      {wanted && permission === 'denied' ? (
        <View className="gap-2 pt-1">
          <AppText variant="bodySemibold">{t('settings.workout.restAlert.blockedTitle')}</AppText>
          <AppText variant="caption" color="secondary">{t('settings.workout.restAlert.blockedText')}</AppText>
          <Button title={t('workouts.activity.openSettings')} variant="secondary" onPress={() => { void Linking.openSettings() }} />
        </View>
      ) : null}
      {wanted && permission === 'undetermined' ? (
        <View className="gap-2 pt-1">
          <AppText variant="caption" color="secondary">{t('settings.workout.restAlert.needsOk')}</AppText>
          <Button title={t('workouts.rest.buzz.turnOn')} variant="secondary" onPress={() => { void restAlertPhone.ask().then(refresh).then(explain) }} />
        </View>
      ) : null}
      {/* Without exact alarms Android delivers when it chooses to. */}
      {wanted && late ? (
        <View className="gap-2 pt-1">
          <AppText variant="caption" color="secondary">{t('settings.workout.restAlert.late')}</AppText>
          <Button title={t('settings.workout.restAlert.exactAllow')} variant="secondary" onPress={openExactAlarmSettings} />
        </View>
      ) : null}
      <ExactAlarmSheet open={explaining} onDone={() => setExplaining(false)} />
    </View>
  )
}
