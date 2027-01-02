import { countParams, planMinutes, type ProgramDay, type Translate } from '@lyftr/shared'

/** "Day 1", as a day is called by its place in the plan. */
export const numberedDay = (t: Translate, number: number): string => t('onboarding.plan.dayNumber', { number }) as string

/** "Day 1: Full body A", or "Day 1" where that is all it is called. */
export function namedDay(t: Translate, number: number, name?: string | null): string {
  const day = numberedDay(t, number)
  const called = name?.trim()
  return called && called !== day ? (t('workouts.finished.dayNamed', { day, name: called }) as string) : day
}

/** "5 exercises, about 35 min". */
export function daySize(t: Translate, day: ProgramDay): string {
  const count = countParams((day.exercises ?? []).length)
  return t('onboarding.plan.size', { exercises: t('onboarding.plan.exercises', count), minutes: planMinutes(day) }) as string
}

// Past this the Start button wraps onto a second line, and the day is named above it anyway.
const LONG_DAY_NAME = 20

/** What the button that starts a day of a program says. */
export const startDay = (t: Translate, name: string): string =>
  t(name.length > LONG_DAY_NAME ? 'programs.page.startWorkout' : 'programs.page.start', { name }) as string
