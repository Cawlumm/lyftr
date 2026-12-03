import { View } from 'react-native'
import { formatNumber, todayStr, useTranslation, type YearReview } from '@lyftr/shared'
import { AppText, Icon } from '../ui'
import { Trophy } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'

// Under the minimum, the recap is not drawn at all; the card says how far along they are.
export function LittleDataCard({ review }: { review: YearReview }) {
  const { t } = useTranslation()
  const { accent } = useTheme()
  const needed = Math.max(1, review.min_workouts)
  const logged = Math.min(review.workouts, needed)
  const remaining = Math.max(1, needed - review.workouts)
  const past = review.year < Number(todayStr().slice(0, 4))
  const label = t('yearReview.little.progressLabel', { logged: formatNumber(review.workouts, { decimals: 0 }), needed: formatNumber(needed, { decimals: 0 }) })
  return (
    <View className="flex-1 items-start justify-center gap-4">
      <View className="h-[72px] w-[72px] items-center justify-center rounded-[22px] bg-brand-500/15">
        <Icon icon={Trophy} size={36} color={accent} />
      </View>
      <AppText variant="title" headingLevel={2} className="text-[28px] leading-[32px]">{t('yearReview.little.title')}</AppText>
      <AppText variant="body" color="secondary" className="text-base leading-6">
        {`${t('yearReview.little.logged', { count: review.workouts, year: String(review.year) })} ${
          // A finished year can't be topped up: say what a recap needs instead of "log N more".
          past ? t('yearReview.little.closed', { min: needed }) : t('yearReview.little.more', { count: remaining })
        }`}
      </AppText>
      <View className="w-full gap-1.5">
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={label}
          accessibilityValue={{ min: 0, max: needed, now: logged }}
          aria-valuemin={0}
          aria-valuemax={needed}
          aria-valuenow={logged}
          className="h-3 w-full overflow-hidden rounded-md bg-surface-muted"
        >
          <View className="h-3 rounded-md bg-brand-700" style={{ width: `${Math.round((logged / needed) * 100)}%` }} />
        </View>
        <AppText variant="caption" color="muted">{label}</AppText>
      </View>
    </View>
  )
}
