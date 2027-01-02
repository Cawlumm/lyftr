import { Linking, Platform, View } from 'react-native'
import { restAlertInForce, useTranslation, type RestAlertMode } from '@lyftr/shared'
import { restAlertPhone, useAlertPermission, useExactAlert, useRestAlert } from '../../lib/restAlert'
import { Button } from '../ui/Button'
import { SegmentedControl } from '../ui/SegmentedControl'
import { AppText } from '../ui/Typography'

// "When a rest ends": what the phone does with the app in the background or the screen locked.
// Only where there is such an alert (Android, or an iPhone build with the native half). With the phone's own
// permission off the choice cannot work, so the row says so and leads to where it is turned on.
export function RestAlertRow() {
  const { t } = useTranslation()
  const { supported, permission, refresh } = useAlertPermission()
  // Off until the person has chosen.
  const mode = useRestAlert(restAlertInForce)
  const setMode = useRestAlert((s) => s.setMode)
  const { exact, ask: askExact } = useExactAlert()
  if (!supported) return null
  const wanted = mode !== 'off'
  return (
    <View testID="rest-alert" className="gap-2 border-t border-surface-border py-3">
      <View>
        <AppText variant="bodySemibold">{t('settings.workout.restAlert.label')}</AppText>
        <AppText variant="caption" color="secondary">{t('settings.workout.restAlert.description')}</AppText>
        {/* Without the exact-alarm permission Android delivers when it chooses to. */}
        {Platform.OS === 'android' && exact !== true ? <AppText variant="caption" color="secondary">{t('settings.workout.restAlert.late')}</AppText> : null}
      </View>
      <SegmentedControl<RestAlertMode>
        value={mode}
        onChange={(next) => { void setMode(next) }}
        options={[
          { value: 'vibrate', label: t('settings.workout.restAlert.vibrate') },
          { value: 'sound', label: t('settings.workout.restAlert.sound') },
          { value: 'off', label: t('settings.workout.restAlert.off') },
        ]}
      />
      {/* Only the build for Google Play can ask (app.config.js). */}
      {wanted && permission === 'granted' && exact === false ? (
        <View className="gap-2 pt-1">
          <AppText variant="caption" color="secondary">{t('settings.workout.restAlert.exactText')}</AppText>
          <Button title={t('workouts.activity.openSettings')} variant="secondary" onPress={askExact} />
        </View>
      ) : null}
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
          <Button title={t('workouts.rest.buzz.turnOn')} variant="secondary" onPress={() => { void restAlertPhone.ask().then(refresh) }} />
        </View>
      ) : null}
    </View>
  )
}
