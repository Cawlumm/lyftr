import { countParams, planMinutes, type ProgramDay, type Translate } from '@lyftr/shared'

/** "5 exercises, about 35 min". */
export function daySize(t: Translate, day: ProgramDay): string {
  const count = countParams((day.exercises ?? []).length)
  return t('onboarding.plan.size', { exercises: t('onboarding.plan.exercises', count), minutes: planMinutes(day) }) as string
}
