import { Image, Pressable, View } from 'react-native'
import { displayWeight, formatNumber, useTranslation, weightShort, type WeightLog } from '@lyftr/shared'
import { BRAND_IMAGES } from '../ui/brand'
import { HIDDEN } from '../ui/hidden'
import { AppText } from '../ui/Typography'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { interactive } from '../ui/interaction'
import type { LucideIcon } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'
import { weighInTime } from '../../lib/weighIn'

// The smaller pieces of the weight page.

/** Today's weigh-in, once it is in. A press changes it. */
export function SaidWeight({ log, unit, onPress }: { log: WeightLog; unit: string; onPress?: () => void }) {
  const { t } = useTranslation()
  const weight = formatNumber(displayWeight(log.weight, unit), { fixed: true })
  const morning = (weighInTime(log.logged_at)?.getHours() ?? 12) < 12
  const when = t(morning ? 'weight.page.thisMorning' : 'weight.page.todayUnit', { unit: weightShort(unit) })
  return (
    <Pressable
      testID="weight-said"
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={`${weight} ${when}`}
      onPress={onPress}
      disabled={!onPress}
      className={`mt-3 min-h-14 flex-row flex-wrap items-baseline gap-2 rounded-2xl active:opacity-60 ${interactive('hover:opacity-80')}`}
    >
      <AppText variant="display" maxFontSizeMultiplier={1.3} className="text-[72px] leading-[78px]" style={{ fontVariant: ['tabular-nums'] }}>{weight}</AppText>
      <AppText variant="bodySemibold" color="secondary">{when}</AppText>
    </Pressable>
  )
}

/** Nothing weighed yet. */
export function FirstWeighIn() {
  const { t } = useTranslation()
  return (
    <View className="items-center gap-2 px-4 py-6">
      <Image source={BRAND_IMAGES.mascotScale} {...HIDDEN} alt="" style={{ width: 180, height: 180 }} />
      <AppText variant="heading" className="text-center text-[24px] leading-[30px]">{t('weight.page.firstTitle')}</AppText>
      <AppText variant="body" color="secondary" className="text-center">{t('weight.page.firstSub')}</AppText>
    </View>
  )
}

/** Something to know about the figures: what waits, what did not come. */
export function WeightNote({ icon, title, text, action }: { icon?: LucideIcon; title: string; text: string; action?: { label: string; onPress: () => void } }) {
  const { colors } = useTheme()
  return (
    <View accessibilityLiveRegion="polite" className="mt-3 flex-row items-center gap-3 rounded-2xl border border-surface-border bg-surface-raised px-4 py-2">
      {icon ? <Icon icon={icon} size="lg" color={colors.txSecondary} /> : null}
      <View className="min-w-0 flex-1">
        <AppText variant="bodySemibold">{title}</AppText>
        <AppText variant="caption">{text}</AppText>
      </View>
      {action ? <Button size="sm" variant="ghost" title={action.label} onPress={action.onPress} /> : null}
    </View>
  )
}

/** Lowest, average and highest of the range. */
export function WeightTrio({ values, unit }: { values: readonly number[]; unit: string }) {
  const { t } = useTranslation()
  const figures = [
    ['lowest', Math.min(...values)],
    ['average', values.reduce((a, b) => a + b, 0) / values.length],
    ['highest', Math.max(...values)],
  ] as const
  return (
    <View className="flex-row flex-wrap">
      {figures.map(([key, lbs]) => (
        <View key={key} className="min-w-[96px] flex-1 items-center">
          <AppText variant="heading" role={undefined} style={{ fontVariant: ['tabular-nums'] }}>{formatNumber(displayWeight(lbs, unit), { fixed: true })}</AppText>
          <AppText variant="caption">{t(`weight.page.${key}`)}</AppText>
        </View>
      ))}
    </View>
  )
}
