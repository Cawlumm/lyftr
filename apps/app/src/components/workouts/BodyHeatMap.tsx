import { memo, useMemo, useState } from 'react'
import { Platform, View } from 'react-native'
import { useTranslation, type YearReviewMuscle } from '@lyftr/shared'
import { muscleChipLabel } from '../../utils/exerciseUtils'
import { AppText } from '../ui'
import { BodySide } from '../figures/ExerciseFigure'
import type { bodyParts, Worked } from '../figures/bodyMuscles'
import { BODY_STEPS } from '../figures/tone'
import { useKit } from '../figures/useKit'

const SIDES = ['front', 'back'] as const
const LABEL_MUSCLES = 3
const TALLEST = 340
const GAP = 16

/** The muscles that took sets, each in one of the steps against the busiest. Sets are added up per part of the body first. */
export const workedMost = (muscles: YearReviewMuscle[], parts: typeof bodyParts): Worked => {
  const sum = new Map<string, number>()
  for (const { muscle, sets } of muscles ?? []) if (sets > 0) for (const part of parts(muscle)) sum.set(part, (sum.get(part) ?? 0) + sets)
  const max = Math.max(0, ...sum.values())
  return { main: [...sum.keys()], also: [], step: Object.fromEntries([...sum].map(([m, sets]) => [m, Math.ceil((sets / max) * BODY_STEPS) - 1])) }
}

/** Front and back of the body, read-only, by how many sets each muscle took. */
export const BodyHeatMap = memo(function BodyHeatMap({ muscles }: { muscles: YearReviewMuscle[] }) {
  const { t } = useTranslation()
  const { kit } = useKit()
  const [width, setWidth] = useState(TALLEST + GAP)
  const worked = useMemo(() => (kit ? workedMost(muscles, kit.bodyParts) : { main: [], also: [] }), [kit, muscles])
  const height = Math.min(TALLEST, width - GAP)
  const top = [...(muscles ?? [])].filter((m) => m.sets > 0).sort((a, b) => b.sets - a.sets).slice(0, LABEL_MUSCLES)
  const summary = `${t('yearReview.top.muscles')}: ${top.map((m) => muscleChipLabel(m.muscle)).join(', ')}`
  const hidden = Platform.OS === 'web' ? { 'aria-hidden': true } : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const }
  return (
    <View accessible accessibilityRole={top.length > 0 ? 'image' : undefined} accessibilityLabel={top.length > 0 ? summary : undefined} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <View {...hidden} className="flex-row items-start justify-center" style={{ gap: GAP }}>
        {SIDES.map((side) => (
          <View key={side} className="items-center gap-1">
            <BodySide side={side} height={height} worked={worked} />
            <AppText variant="caption" color="muted">{t(`bodyMap.${side}`)}</AppText>
          </View>
        ))}
      </View>
    </View>
  )
})
