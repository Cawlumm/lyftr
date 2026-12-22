import { countParams, setInputs, trackingTypeOf, type ProgramExercise, type Translate } from '@lyftr/shared'

const positive = (values: (number | undefined)[]) => values.filter((v): v is number => !!v && v > 0)

// A planned exercise in words: "3 sets of 10 reps", "3 sets of 8 to 12 reps", "3 sets of 20
// seconds". Only what the plan holds is said: with no usable target it is the set count alone.
export function setTargets(ex: ProgramExercise, t: Translate): string {
  const sets = ex.sets ?? []
  const count = countParams(sets.length)
  const inputs = setInputs(trackingTypeOf(ex.exercise))
  const seconds = positive(sets.map((s) => s.target_duration))
  const reps = positive(sets.map((s) => s.target_reps))
  let target: string | null = null
  if (seconds.length > 0 && (inputs.duration || reps.length === 0)) {
    target = t('onboarding.plan.target.seconds', countParams(Math.max(...seconds))) as string
  } else if (inputs.reps && reps.length > 0) {
    const [low, high] = [Math.min(...reps), Math.max(...reps)]
    target = (low === high ? t('onboarding.plan.target.reps', countParams(high)) : t('onboarding.plan.target.repsRange', { low, high })) as string
  }
  return (target ? t('onboarding.plan.setsOf', { ...count, target }) : t('onboarding.plan.sets', count)) as string
}
