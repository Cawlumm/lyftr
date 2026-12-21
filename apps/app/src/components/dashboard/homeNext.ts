import {
  FIRST_WORKOUTS, dayLabel, nextPlannedDay, nextWorkoutDay, upcomingDayLabel, i18n, todayStr,
  type Program, type ProgramDay, type UserSettings,
} from '@lyftr/shared'

// What Home's first card is about. Exactly one of these, so Home has one main button.
export type HomeNext =
  | { kind: 'live'; name: string }
  | { kind: 'plan'; program: Program; day: ProgramDay; name: string; when: string }
  // No plan, and the server can build one from the onboarding answers (or from what it assumes).
  | { kind: 'build'; assumed: boolean }
  | { kind: 'failed' }
  // Trains without a plan. `canBuild` keeps a way to ask for one.
  | { kind: 'free'; canBuild: boolean }

export interface QueuedWorkout {
  program_id?: number | null
  program_day_id?: number | null
  started_at?: string
}

export const hasAnswers = (s: UserSettings): boolean =>
  !!s.goal || !!s.days_per_week || !!s.experience || (s.equipment ?? []).length > 0

export function homeNext(s: {
  sessionName: string | null
  programs: Program[]
  programsMissing: boolean
  queued: QueuedWorkout[]
  /** The day of every finished workout, the queued ones included. */
  trained: string[]
  settings: UserSettings
}): HomeNext {
  if (s.sessionName !== null) return { kind: 'live', name: s.sessionName }
  if (s.programsMissing) return { kind: 'failed' }
  const next = nextPlannedDay(s.programs, s.queued)
  if (next) return { kind: 'plan', ...next, name: dayLabel(next.day, next.day.order_index), when: whenLabel(s.trained, s.settings.days_per_week) }
  // An instance older than onboarding has no starter plan to ask for, and never sends this field.
  const canBuild = 'onboarded_at' in s.settings && s.programs.length === 0
  if (canBuild && s.trained.length < FIRST_WORKOUTS) return { kind: 'build', assumed: !hasAnswers(s.settings) }
  return { kind: 'free', canBuild: canBuild && hasAnswers(s.settings) }
}

// "Next workout, Wednesday". Without an answered number of days there is no day to name.
function whenLabel(trained: string[], daysPerWeek: number | undefined): string {
  if (trained.length === 0) return i18n.t('home.next.first')
  if (!daysPerWeek) return i18n.t('home.next.label')
  const today = todayStr()
  const day = nextWorkoutDay({ daysPerWeek, trained, today })
  if (day === today) return i18n.t('home.next.today')
  const named = upcomingDayLabel(day)
  return named === i18n.t('common.day.tomorrow') ? i18n.t('home.next.tomorrow') : i18n.t('home.next.onDay', { day: named })
}
