import { Pressable, Text, View } from 'react-native'
import { fmtClock, useTranslation } from '@lyftr/shared'
import { AppText, Sheet, Toggle } from '../../ui'
import { Minus, Plus } from '../../ui/icons'
import { WEB_BUTTON, interactive } from '../../ui/interaction'
import { haptic } from '../../../lib/haptics'
import { useTheme } from '../../../theme/useTheme'
import { useSettingsStore } from '../../../lib/lyftr'

const LENGTHS = [0, 60, 90, 120, 180]
const LONGEST = 3600

/** One exercise's rest: the number, and the usual lengths. */
export function RestSheet({ open, name, value, onChange, onClose }: {
  open: boolean
  name: string
  value: number
  onChange: (seconds: number) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { colors, accent } = useTheme()
  const off = useSettingsStore((s) => s.settings.rest_enabled === false)
  const setRestEnabled = useSettingsStore((s) => s.setRestEnabled)
  const set = (seconds: number) => { haptic.select(); onChange(Math.max(0, Math.min(LONGEST, seconds))) }
  const nudge = (by: number, Icon: typeof Plus, label: string) => (
    <Pressable onPress={() => set(value + by)} accessibilityRole={WEB_BUTTON} accessibilityLabel={label} className={`h-[50px] w-[72px] items-center justify-center rounded-full bg-surface-muted active:opacity-60 ${interactive('hover:opacity-80')}`}>
      <Icon size={22} color={colors.txPrimary} />
    </Pressable>
  )
  return (
    <Sheet open={open} onClose={onClose} labelledBy="gym-rest-length" width="sm">
      <View className="px-5">
        <View className="min-h-12 flex-row items-center gap-3">
          <View className="flex-1">
            <View nativeID="gym-rest-length"><AppText variant="heading">{t('workouts.howTo.restTitle')}</AppText></View>
            <AppText variant="caption" color="secondary" numberOfLines={1}>{name}</AppText>
          </View>
          <Pressable onPress={onClose} accessibilityRole={WEB_BUTTON} className="min-h-11 min-w-14 items-end justify-center active:opacity-60">
            <Text className="font-sans-bold text-base" style={{ color: accent }}>{t('common.done')}</Text>
          </Pressable>
        </View>
        {off ? (
          <View testID="gym-rest-off" className="min-h-11 flex-row items-center gap-3">
            <View className="flex-1"><AppText variant="caption">{t('common.rest.timerIsOff')}</AppText></View>
            <Toggle value={false} onValueChange={(on) => { void setRestEnabled(on) }} accessibilityLabel={t('settings.workout.restTimer.label')} />
          </View>
        ) : null}
        <View className="min-h-[62px] flex-row items-center justify-between">
          {nudge(-15, Minus, t('workouts.rest.shorten'))}
          <Text testID="gym-rest-length-value" accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.3} className="font-display text-[54px] leading-[62px] text-tx-primary" style={{ fontVariant: ['tabular-nums'] }}>{value ? fmtClock(value) : t('workouts.rest.off')}</Text>
          {nudge(15, Plus, t('workouts.rest.extend'))}
        </View>
        <View className="flex-row flex-wrap gap-[7px] pt-2">
          {LENGTHS.map((seconds) => {
            const on = seconds === value
            return (
              <Pressable
                key={seconds}
                onPress={() => set(seconds)}
                accessibilityRole={WEB_BUTTON}
                accessibilityState={{ selected: on }}
                aria-pressed={on}
                className={`min-h-11 min-w-14 flex-1 items-center justify-center rounded-full active:opacity-70 ${on ? 'bg-tx-primary' : 'bg-surface-muted'}`}
              >
                <Text className={`font-sans-semibold text-[15px] ${on ? 'text-tx-inverse' : 'text-tx-primary'}`}>{seconds ? fmtClock(seconds) : t('workouts.rest.off')}</Text>
              </Pressable>
            )
          })}
        </View>
      </View>
    </Sheet>
  )
}
