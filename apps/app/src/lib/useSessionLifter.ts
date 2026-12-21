import { useMemo } from 'react'
import { lifterStage, needsWeight, type ActiveSessionExercise, type LifterStage } from '@lyftr/shared'
import { useSettingsStore, useTrainingHistory, useWorkoutSession } from './lyftr'

// How much help the running workout gives. The count taken when it started decides, so the screen
// is right in its first frame and does not change its mind halfway; the live count stands in for a
// session started before it was known.
export function useSessionLifter(): LifterStage {
  const experience = useSettingsStore((s) => s.settings.experience)
  const atStart = useWorkoutSession((s) => s.session?.finished_before)
  const known = useTrainingHistory((s) => s.finished)
  const finished = typeof atStart === 'number' ? atStart : known
  return useMemo(() => lifterStage(experience, finished), [experience, finished])
}

// Which exercises get the tip on picking a weight: it asks for one, the plan sets none, and none
// was ever logged for it. Decided by the plan and the past, not by what is being typed, so nothing
// moves under the finger.
export function useWeightTip(stage: LifterStage): (ex: ActiveSessionExercise) => boolean {
  const weighted = useTrainingHistory((s) => s.weighted)
  const historyKnown = useTrainingHistory((s) => s.finished !== null) || stage.firstWorkout
  return (ex) =>
    stage.newLifter && historyKnown && needsWeight(ex.exercise) &&
    ex.sets.every((s) => !(s.target_weight > 0)) && !weighted.has(ex.exercise_id)
}
