import { View } from 'react-native'
import { shortExerciseName, countParams, dayLabel, liftKindOf, trackingTypeOf, useTranslation, type ProgramDay, type ProgramExercise } from '@lyftr/shared'
import { AppText } from '../ui/Typography'
import { CHOICE, ON_NAVY, PLAN_TILE } from '../ui/objects/hues'
import { COLORS } from '../ui/lyftrBar/shape'
import { SoftEllipse } from '../ui/SoftEllipse'
import { muscleLabel } from '../../utils/exerciseUtils'
import { useTheme } from '../../theme/useTheme'
import { ExerciseImage } from '../workouts/ExerciseImage'
import { OptionObject } from './OptionObject'
import { objectForEquipment } from './options'
import { timedObject } from '../ui/objects'
import { PlanRow } from './PlanArrival'
import { setTargets } from './setTargets'

const upperFirst = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1)

const TILE = 48
const PICTURE = 42

// The photo shows what the exercise is; its equipment stands in until the photo is there, or if it never is.
function ExerciseRow({ ex }: { ex: ProgramExercise }) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const tile = PLAN_TILE[isDark ? 'dark' : 'light']
  const muscle = ex.exercise?.muscle_group
  const targets = setTargets(ex, t)
  // The catalog writes muscles in lower case.
  const line = muscle ? upperFirst(`${muscleLabel(muscle)} · ${targets}`) : targets
  return (
    <View testID="plan-exercise" accessible accessibilityRole="text" accessibilityLabel={`${ex.exercise?.name}, ${line}`} className="flex-row items-center gap-3.5 border-t border-surface-border px-4 py-[9px]">
      <ExerciseImage
        size="tile"
        url={ex.exercise?.image_url}
        photo={{ exerciseId: ex.exercise_id, photoId: ex.exercise?.photo_id }}
        fallback={
          <View className="items-center justify-center overflow-hidden rounded-xl" style={{ width: TILE, height: TILE, backgroundColor: tile.edge }}>
            <SoftEllipse width={TILE} height={TILE} color={tile.middle} opacity={1} />
            <OptionObject objectKey={timedObject(trackingTypeOf(ex.exercise), liftKindOf(ex.exercise?.equipment) === 'beads') ?? objectForEquipment(ex.exercise?.equipment)} size={PICTURE} />
          </View>
        }
      />
      <View className="flex-1">
        <AppText variant="bodySemibold" className="text-[15px] leading-[20px]" numberOfLines={2}>{shortExerciseName(ex.exercise?.name ?? '')}</AppText>
        <AppText variant="caption" color="secondary" className="text-[13px] leading-[18px]">{line}</AppText>
      </View>
    </View>
  )
}

// One day of the plan with the exercises it really holds. Its heading is the app icon's navy: the
// barbell lands as that icon, and the card opens out of it.
export function DayCard({ day }: { day: ProgramDay }) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const exercises = day.exercises ?? []
  return (
    <View testID="plan-day" className="overflow-hidden rounded-3xl border bg-surface-raised" style={{ borderColor: CHOICE[isDark ? 'dark' : 'light'].edge }}>
      <View className="flex-row items-center justify-between gap-3 px-4 pb-3.5 pt-4" style={{ backgroundColor: COLORS.navy }}>
        <AppText variant="heading" headingLevel={2} className="flex-1" style={{ fontSize: 24, lineHeight: 28, letterSpacing: -0.4, color: ON_NAVY.text }} numberOfLines={2}>{dayLabel(day, day.order_index)}</AppText>
        <AppText variant="caption" className="font-sans-semibold text-[13px] leading-[18px]" style={{ color: ON_NAVY.quiet }}>{t('onboarding.plan.exercises', countParams(exercises.length))}</AppText>
      </View>
      {exercises.map((ex, i) => (
        <PlanRow key={ex.id ?? i} index={i}><ExerciseRow ex={ex} /></PlanRow>
      ))}
    </View>
  )
}
