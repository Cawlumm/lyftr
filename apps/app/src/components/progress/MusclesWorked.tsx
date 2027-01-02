import { useMemo, useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { formatNumber, MAP_SPANS, muscleSets, sentenceCase, useTranslation, type MapSpan, type Workout } from '@lyftr/shared'
import { AppText, SegmentedControl } from '../ui'
import { BodyHeatMap } from '../workouts/BodyHeatMap'
import { openPro, useFree } from '../../shop/free'
import { muscleChipLabel } from '../../utils/exerciseUtils'

/** "What you worked": the body by how many sets each muscle took in a stretch of time, and the numbers. */
export function MusclesWorked({ workouts, today }: { workouts: Workout[]; today: string }) {
  const { t } = useTranslation()
  const narrow = useWindowDimensions().width < 360
  const { maps } = useFree()
  const toPro = () => openPro('muscles')
  const all = useMemo(() => Object.fromEntries(MAP_SPANS.map((span) => [span, muscleSets(workouts, today, span)])) as Record<MapSpan, ReturnType<typeof muscleSets>>, [workouts, today])
  const [picked, setPicked] = useState<MapSpan | null>(null)
  if (!all.all.length) return null
  // Until one is picked: the shortest with something in it.
  const shown = picked && maps(picked) ? picked : MAP_SPANS.find((span) => maps(span) && all[span].length) ?? 'week'
  const muscles = all[shown]
  return (
    <View className="mt-6 gap-3">
      <AppText variant="heading">{t('training.muscles.title')}</AppText>
      <View role="group" accessibilityLabel={t('exercises.history.rangeLabel')}>
        <SegmentedControl
          size={narrow ? 'sm' : 'md'}
          options={MAP_SPANS.map((span) => ({ value: span, label: t(`training.muscles.span.${span}`), pro: !maps(span) }))}
          value={shown}
          onChange={setPicked}
          onPro={toPro}
        />
      </View>
      {muscles.length ? (
        <>
          <BodyHeatMap muscles={muscles} />
          <View>
            {muscles.map(({ muscle, sets }, i) => (
              <View key={muscle} accessible className={`min-h-11 flex-row items-center justify-between gap-3 ${i ? 'border-t border-surface-border/60' : ''}`}>
                <AppText variant="body" className="min-w-0 flex-1">{sentenceCase(muscleChipLabel(muscle))}</AppText>
                <AppText variant="bodySemibold" style={{ fontVariant: ['tabular-nums'] }}>{t('training.muscles.sets', { count: sets, n: formatNumber(sets, { decimals: 0, grouped: true }) })}</AppText>
              </View>
            ))}
          </View>
        </>
      ) : <AppText variant="body" color="secondary" className="py-6 text-center">{t(`training.muscles.none.${shown as 'week' | 'month' | 'year'}`)}</AppText>}
    </View>
  )
}
