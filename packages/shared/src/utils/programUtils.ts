// Program day/cycle helpers. Ported verbatim from web/src/utils/programUtils.ts so
// web and mobile share one implementation of the multi-day-program logic.
import type { ActiveSession, ActiveSessionExercise, Program, ProgramDay, ProgramExercise, SessionPlan } from '../types'
import { i18n } from '../i18n'

// Workout days only — rest days carry no exercises and can't be "started" or
// "loaded". Used everywhere a picker needs to offer a day to load/start from.
export const workoutDays = (program: Program): ProgramDay[] =>
  (program.days ?? []).filter((d) => !d.is_rest_day)

// The Day due today per the cycle, computed server-side as
// Program.current_day_index: the next workout day after the most recently logged
// one (rest days are never due). Undefined for a program with no days yet.
export const todaysDay = (program: Program): ProgramDay | undefined =>
  (program.days ?? [])[program.current_day_index]

export const dayLabel = (day: ProgramDay, idx: number): string =>
  day.name?.trim() || (day.is_rest_day ? i18n.t('programs.day.rest') : i18n.t('programs.day.numbered', { number: idx + 1 }))

// A day is startable/loadable only if it's a workout day that actually has
// exercises — a rest day or an empty day is never "due" and can't seed a session.
// Takes `undefined` directly (as `todaysDay()` returns) so callers don't need a
// separate null-guard before calling this.
export const isDayStartable = (day: ProgramDay | undefined): day is ProgramDay =>
  !!day && !day.is_rest_day && (day.exercises ?? []).length > 0

// The name a session started from a program day is saved under: the day's, or the program's when it
// has only the one day.
export const sessionNameForDay = (program: Program, day: ProgramDay): string =>
  (program.days?.length ?? 0) > 1 ? dayLabel(day, day.order_index) : program.name

// A workout's name as it is shown. Ones saved before had the program in front ("Push Pull Legs —
// Push A"): they read as the day. What is stored stays as it is.
export const workoutTitle = (workout: { name: string; program_id?: number | null }): string => {
  const at = workout.program_id ? workout.name.indexOf(' — ') : -1
  return at < 0 ? workout.name : workout.name.slice(at + 3)
}

// The workout day after `day` in the cycle, wrapping, the way the server picks the due day: rest
// days and days without exercises are passed over. Undefined when there is no other.
export function dayAfter(program: Program, day: ProgramDay): ProgramDay | undefined {
  const days = program.days ?? []
  const at = days.findIndex((d) => (day.id != null ? d.id === day.id : d === day))
  if (at < 0) return undefined
  return [...days.slice(at + 1), ...days.slice(0, at)].find(isDayStartable)
}

export function sessionPlan(program: Program, day: ProgramDay): SessionPlan {
  const next = dayAfter(program, day)
  return { day_name: dayLabel(day, day.order_index), next_day_name: next ? dayLabel(next, next.order_index) : null }
}

// What a running workout is called on screen: the plan's own name for the day ("Full body A").
export const sessionTitle = (session: Pick<ActiveSession, 'name' | 'plan'>): string => session.plan?.day_name || session.name

// Flattened, so the auto-progression review banner surfaces a suggestion no matter
// which day it landed on (the user may not have that day selected/expanded when it
// lands).
export const allExercises = (program: Program): ProgramExercise[] =>
  (program.days ?? []).flatMap((d) => d.exercises ?? [])

// Whether any day in a list has at least one exercise on a workout (non-rest)
// day — the "is there anything to actually run" check the create/edit-program
// forms use before letting the user submit. Structural rather than typed to
// ProgramDay so it also accepts the day/exercise editors' local draft shape.
export const hasWorkoutExercises = (days: { is_rest_day: boolean; exercises: unknown[] }[]): boolean =>
  days.some((d) => !d.is_rest_day && d.exercises.length > 0)

export const programExerciseCount = (program: Program): number => allExercises(program).length

export const programSetCount = (program: Program): number =>
  allExercises(program).reduce((s, e) => s + (e.sets ?? []).length, 0)

// Builds a live ActiveSession's exercises from one program Day, linking each set
// back to its ProgramSet id so finishing the workout can auto-progress that
// specific target (#40).
export function activeSessionExercisesForDay(day: ProgramDay): ActiveSessionExercise[] {
  return (day.exercises ?? []).map((ex) => ({
    exercise_id: ex.exercise_id,
    exercise: ex.exercise,
    notes: ex.notes || '',
    rest_seconds: ex.rest_seconds,
    superset_group: ex.superset_group ?? null,
    sets: (ex.sets ?? []).map((s) => ({
      set_number: s.set_number,
      target_reps: s.target_reps,
      target_weight: s.target_weight,
      // Not copied into the logged time: a stopwatch counts on from what the set already holds.
      // A ticked set with no time of its own is saved as its target (buildPayload).
      ...(s.target_duration ? { target_duration: s.target_duration } : {}),
      ...(s.target_distance ? { target_distance: s.target_distance } : {}),
      actual_reps: s.target_reps,
      actual_weight: s.target_weight,
      completed: false,
      program_set_id: s.id,
    })),
  }))
}
