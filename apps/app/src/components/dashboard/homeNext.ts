import {
  FIRST_WORKOUTS, dayLabel, nextPlannedDay,
  type Program, type ProgramDay, type UserSettings,
} from '@lyftr/shared'

// What Home is about. Exactly one of these, so Home has one main button.
export type HomeNext =
  | { kind: 'live'; name: string }
  | { kind: 'plan'; program: Program; day: ProgramDay; name: string }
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
  if (next) return { kind: 'plan', ...next, name: dayLabel(next.day, next.day.order_index) }
  // An instance older than onboarding has no starter plan to ask for, and never sends this field.
  const canBuild = 'onboarded_at' in s.settings && s.programs.length === 0
  if (canBuild && s.trained.length < FIRST_WORKOUTS) return { kind: 'build', assumed: !hasAnswers(s.settings) }
  return { kind: 'free', canBuild: canBuild && hasAnswers(s.settings) }
}
