import { View } from 'react-native'
import { trainingWeeks, useTranslation, type TrainingWeeks, type WeeksHeld } from '@lyftr/shared'
import { AppText } from '../ui'

/** Only the phone keeps what each week was planned with (phone/weeks.ts). Without that a new number
 *  of days would rewrite the weeks before it, so nothing is counted. */
export const weeksOf = (held: WeeksHeld | null, trained: string[], today: string, daysPerWeek: number | undefined): TrainingWeeks | null =>
  held && trainingWeeks({ ...held, trained, today, daysPerWeek })

/** Weeks in a row, over the week they go on in. One week is no row yet. */
export function WeeksLine({ weeks }: { weeks: TrainingWeeks | null }) {
  const { t } = useTranslation()
  if (!weeks || weeks.inARow < 2) return null
  return (
    <View testID="weeks-in-a-row" accessible className="mb-1.5 flex-row flex-wrap items-baseline justify-between gap-x-3">
      <AppText variant="bodySemibold">{t('stack.weeks.inARow', { count: weeks.inARow })}</AppText>
      <AppText variant="caption" color="secondary">{weeks.spare ? t('stack.weeks.spare') : t('stack.weeks.toSpare', { count: weeks.toSpare })}</AppText>
    </View>
  )
}
