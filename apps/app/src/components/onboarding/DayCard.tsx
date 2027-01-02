import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { shortExerciseName, useTranslation, type Exercise, type ProgramDay, type ProgramExercise, type Translate } from '@lyftr/shared'
import { AppText } from '../ui/Typography'
import { CHOICE, ON_NAVY } from '../ui/objects/hues'
import { COLORS } from '../ui/lyftrBar/shape'
import { daySize, namedDay } from '../../lib/daySize'
import { useTheme } from '../../theme/useTheme'
import { EquipmentTile } from '../workouts/EquipmentTile'
import { ExerciseImage } from '../workouts/ExerciseImage'
import { HowToSheet } from '../workouts/HowToSheet'
import { interactive, PRESS } from '../ui/interaction'
import { PlanRow } from './PlanArrival'
import { setTargets } from './setTargets'

const TILE = 48

// The picture shows what the exercise is; its equipment stands in where there is none, or until it is there.
function ExerciseRow({ ex, onLook }: { ex: ProgramExercise; onLook: (exercise: Exercise) => void }) {
  const { t } = useTranslation()
  const line = setTargets(ex, t)
  return (
    <Pressable testID="plan-exercise" accessibilityRole="button" accessibilityLabel={`${ex.exercise?.name}, ${line}`} onPress={() => { if (ex.exercise) onLook(ex.exercise) }} className={`flex-row items-center gap-3.5 border-t border-surface-border px-4 py-[7px] ${PRESS.row} ${interactive('hover:bg-surface-muted', { inset: true })}`}>
      <ExerciseImage
        size="tile"
        exercise={ex.exercise}
        url={ex.exercise?.image_url}
        photo={{ exerciseId: ex.exercise_id, photoId: ex.exercise?.photo_id }}
        fallback={<EquipmentTile exercise={ex.exercise} size={TILE} />}
      />
      <View className="flex-1">
        <AppText variant="bodySemibold" className="text-[15px] leading-[20px]" numberOfLines={2}>{shortExerciseName(ex.exercise?.name ?? '')}</AppText>
        <AppText variant="caption" color="secondary" className="text-[13px] leading-[18px]">{line}</AppText>
      </View>
    </Pressable>
  )
}

// One day of the plan with the exercises it really holds, by its number and the name it goes by later.
// Its heading is the app icon's navy: the barbell lands as that icon, and the card opens out of it.
export function DayCard({ day, number }: { day: ProgramDay; number: number }) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const exercises = day.exercises ?? []
  // The sheet stands inside the card, so that over the sheet of the other days it opens on top of it.
  const [looking, setLooking] = useState<Exercise | null>(null)
  return (
    <View testID="plan-day" className="overflow-hidden rounded-3xl border bg-surface-raised" style={{ borderColor: CHOICE[isDark ? 'dark' : 'light'].edge }}>
      <View className="flex-row flex-wrap items-baseline justify-between gap-x-3 px-4 pb-3.5 pt-4" style={{ backgroundColor: COLORS.navy }}>
        <AppText variant="heading" headingLevel={2} style={{ fontSize: 24, lineHeight: 28, letterSpacing: -0.4, color: ON_NAVY.text }} numberOfLines={2}>{namedDay(t, number, day.name)}</AppText>
        <AppText variant="caption" className="font-sans-semibold text-[13px] leading-[18px]" style={{ color: ON_NAVY.quiet }}>{daySize(t, day)}</AppText>
      </View>
      {exercises.map((ex, i) => (
        <PlanRow key={ex.id ?? i} index={i}><ExerciseRow ex={ex} onLook={setLooking} /></PlanRow>
      ))}
      <HowToSheet exercise={looking} action={t('common.done')} onAction={() => setLooking(null)} onClose={() => setLooking(null)} />
    </View>
  )
}
