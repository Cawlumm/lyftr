import { i18n } from '../i18n'
import type { Set as WorkoutSet } from '../types'
import type { Workout } from '../types'
import { calcVolume, countWorkingSets } from './workout'
import { displayToLbs, displayVolume, displayWeight, resolveWeightLbs } from './weight'

// A set as the workout forms edit it: weight in DISPLAY units. The extra fields have no
// input on these screens yet, but they ride along untouched so editing a workout never
// erases what an import or the API wrote. Absent stays absent — never 0.
export interface FormSet {
  set_number: number
  reps: number
  weight: number
  duration?: number
  distance?: number
  rpe?: number
  is_warmup?: boolean
  // The stored lbs this set was seeded from. Weights are shown rounded, so converting the shown
  // value back drifts; while `weight` still equals the rounded display of this, the original wins.
  origLbs?: number
}

const EXTRA_KEYS = ['duration', 'distance', 'rpe', 'is_warmup'] as const

function pickExtras(src: Partial<Pick<FormSet, (typeof EXTRA_KEYS)[number]>>) {
  const out: Partial<Pick<FormSet, (typeof EXTRA_KEYS)[number]>> = {}
  for (const k of EXTRA_KEYS) if (src[k] != null) (out as Record<string, unknown>)[k] = src[k]
  return out
}

// API set (weight in lbs) -> editable form set (weight in the user's unit).
export const apiSetToForm = (s: WorkoutSet, unit: string): FormSet => ({
  set_number: s.set_number,
  reps: s.reps,
  weight: displayWeight(s.weight, unit),
  origLbs: s.weight,
  ...pickExtras(s),
})

// The lbs a form set saves as: its exact stored value while the weight is untouched.
export const formSetLbs = (s: FormSet, unit: string): number =>
  s.origLbs != null ? resolveWeightLbs(String(s.weight), s.origLbs, unit) : displayToLbs(s.weight, unit)

// Form set -> CreateSetReq body (weight back to lbs). Spreading keeps every extra field.
export const formSetToReq = (s: FormSet, unit: string): FormSet => {
  const { origLbs: _origLbs, ...rest } = s
  return { ...rest, weight: formSetLbs(s, unit) }
}

// Drop one set and renumber the rest 1..n (warm-ups are numbered like any other set), so the
// next added set never repeats a number.
export const removeFormSet = <T extends { set_number: number }>(sets: T[], index: number): T[] =>
  sets.filter((_, i) => i !== index).map((s, i) => (s.set_number === i + 1 ? s : { ...s, set_number: i + 1 }))

// Header summary for a workout form, defined exactly as the saved views define it: working
// sets only (warm-ups excluded), volume = Σ reps × weight, in the user's unit.
export function formSummary(exercises: { sets: FormSet[] }[], unit: string) {
  const asWorkout = {
    exercises: exercises.map((ex) => ({
      sets: ex.sets.map((s) => ({ ...s, weight: formSetLbs(s, unit) })),
    })),
  } as unknown as Pick<Workout, 'exercises'>
  return {
    exerciseCount: exercises.length,
    setCount: countWorkingSets(asWorkout),
    volume: displayVolume(calcVolume(asWorkout), unit),
  }
}

// A set added by hand: empty, not a warm-up, none of the extra measurements.
export const newFormSet = (setNumber: number): FormSet => ({
  set_number: setNumber,
  reps: 0,
  weight: 0,
  is_warmup: false,
})

// Format whole seconds as m:ss (e.g. 90 → "1:30"). Shared by the rest banner and
// the minimized session-pill chip.
export function fmtClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60)
  return `${m}:${String(totalSeconds % 60).padStart(2, '0')}`
}

// Index of the first not-completed set after `afterIdx`, or -1 if none. Shared by
// gym-mode auto-advance (which set to focus after completing one) and the rest
// banner's "set N next" label so the two can never drift out of sync.
export function nextIncompleteSet(sets: { completed?: boolean }[], afterIdx: number): number {
  return sets.findIndex((s, i) => i > afterIdx && !s.completed)
}

// One value per exercise, 0..1: the share of its sets completed. An exercise with no sets
// is 0, never NaN. Gym Mode draws one progress segment from each.
export function exerciseFractions(exercises: { sets: { completed?: boolean }[] }[]): number[] {
  return exercises.map(({ sets }) => (sets.length ? sets.filter((s) => s.completed).length / sets.length : 0))
}

// Elapsed time for a running workout: h:mm:ss once past an hour, mm:ss below it.
// Both parts are zero-padded — unlike fmtClock, which leaves the minute bare. That is
// deliberate: this one sits in a fixed-width slot (the session pill, the active-workout
// header) where an unpadded minute makes the digits jump as it ticks past 9:59.
export function formatElapsed(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

// Rest interval as a compact label: whole minutes collapse to "2m", anything else
// stays in seconds ("90s"). Shown on program and workout set rows.
export const restLabel = (s: number): string =>
  s % 60 === 0 && s >= 60
    ? i18n.t('common.duration.minutes', { value: s / 60 })
    : i18n.t('common.duration.seconds', { value: s })

// "8", "8–12", or an em dash when there's nothing to show. Used for the planned
// reps/weight spread across an exercise's sets in gym mode.
export const numericRange = (values: number[]): string => {
  if (values.length === 0) return '—'
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  return lo === hi ? String(lo) : `${lo}–${hi}`
}
