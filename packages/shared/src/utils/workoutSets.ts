import { i18n } from '../i18n'
import type { Set as WorkoutSet } from '../types'
import type { Workout } from '../types'
import { calcVolume, countWorkingSets } from './workout'
import { formatNumber } from './number'
import { displayToLbs, displayVolume, displayWeight, resolveWeightLbs } from './weight'

// A set as the workout forms edit it: weight in DISPLAY units. Duration and distance ride along
// untouched so editing a workout never erases what an import or the API wrote; the warm-up flag
// and RPE have their own menu (SetOptionsSheet). Absent stays absent — never 0.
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

// The one rule for an RPE value, shared by the session store and the workout forms: rounded to a
// half step, held to 0..10 (what the API accepts), and 0, NaN or absent mean unset (undefined).
export function normaliseRpe(rpe: number | null | undefined): number | undefined {
  if (rpe == null || !Number.isFinite(rpe)) return undefined
  return Math.min(10, Math.max(0, Math.round(rpe * 2) / 2)) || undefined
}

function pickExtras(src: Partial<Pick<FormSet, (typeof EXTRA_KEYS)[number]>>) {
  const out: Partial<Pick<FormSet, (typeof EXTRA_KEYS)[number]>> = {}
  for (const k of EXTRA_KEYS) if (src[k] != null) (out as Record<string, unknown>)[k] = src[k]
  // A value an older version or an import left out of range would make every save of this workout a 400.
  const rpe = normaliseRpe(src.rpe)
  if (rpe == null) delete out.rpe
  else out.rpe = rpe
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

// A set being typed, moved to another unit without changing what it weighs: it keeps the exact
// lbs and shows them the new way.
export const convertFormSet = <T extends { weight: number; origLbs?: number }>(s: T, from: string, to: string): T => {
  if (!(s.weight > 0)) return s
  const origLbs = formSetLbs(s as unknown as FormSet, from)
  return { ...s, weight: displayWeight(origLbs, to), origLbs }
}

export const convertFormExercises = <T extends { sets: { weight: number; origLbs?: number }[] }>(exercises: T[], from: string, to: string): T[] =>
  exercises.map((ex) => ({ ...ex, sets: ex.sets.map((s) => convertFormSet(s, from, to)) }))

// Form set -> CreateSetReq body (weight back to lbs). Spreading keeps every extra field.
export const formSetToReq = (s: FormSet, unit: string): FormSet => {
  const { origLbs: _origLbs, ...rest } = s
  return { ...rest, weight: formSetLbs(s, unit) }
}

// Drop one set and renumber the rest 1..n (warm-ups are numbered like any other set), so the
// next added set never repeats a number.
export const removeFormSet = <T extends { set_number: number }>(sets: T[], index: number): T[] =>
  sets.filter((_, i) => i !== index).map((s, i) => (s.set_number === i + 1 ? s : { ...s, set_number: i + 1 }))

// Set the warm-up flag of one set; numbering and order do not change.
export const setFormSetWarmup = <T extends { is_warmup?: boolean }>(sets: T[], index: number, on: boolean): T[] =>
  sets.map((s, i) => (i === index ? { ...s, is_warmup: on } : s))

// Set (or clear, with undefined) the RPE of one set; a cleared one has no key, never 0.
export const setFormSetRpe = <T extends { rpe?: number }>(sets: T[], index: number, rpe: number | undefined): T[] =>
  sets.map((s, i) => {
    if (i !== index) return s
    const { rpe: _drop, ...rest } = s
    const value = normaliseRpe(rpe)
    return (value ? { ...rest, rpe: value } : rest) as T
  })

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

// The sets that count toward progress: working sets, and every set for an exercise that is
// warm-ups only (so it can still be finished).
type Tickable = { completed?: boolean; is_warmup?: boolean }
const workingSets = <T extends Tickable>(sets: T[]): T[] => sets.filter((s) => !s.is_warmup)

// Working sets ticked / working sets. Ticking a warm-up moves nothing; a warm-up-only exercise is 0/0.
export function setProgress(sets: Tickable[]): { done: number; total: number } {
  const working = workingSets(sets)
  return { done: working.filter((s) => s.completed).length, total: working.length }
}

// Every working set ticked; a warm-up-only exercise is done when all of its sets are. No sets is not done.
export function exerciseDone(sets: Tickable[]): boolean {
  const working = workingSets(sets)
  const counted = working.length > 0 ? working : sets
  return counted.length > 0 && counted.every((s) => s.completed)
}

// A set still to be done. A warm-up with a working set done after it was skipped, and is not asked
// for again.
export const isOpenSet = (sets: Tickable[], i: number): boolean =>
  !!sets[i] && !sets[i].completed && !(sets[i].is_warmup && sets.some((s, j) => j > i && s.completed && !s.is_warmup))

// The set of an exercise to do next, or -1 when the exercise is done.
export function nextOpenSet(sets: Tickable[]): number {
  return exerciseDone(sets) ? -1 : sets.findIndex((_, i) => isOpenSet(sets, i))
}

// Where the workout's cursor goes on an exercise: its next set, or with none left the last one done,
// so that a skipped warm-up is not what it lands on.
export function cursorSet(sets: Tickable[]): number {
  const open = nextOpenSet(sets)
  if (open >= 0) return open
  return Math.max(0, sets.reduce((last, s, i) => (s.completed ? i : last), -1))
}

// The first exercise after `from` with something still to do, round to the start; -1 when none.
export function nextOpenExercise(rows: { sets: Tickable[] }[], from = -1): number {
  const others = from < 0 ? rows.length : rows.length - 1
  for (let k = 1; k <= others; k++) {
    const i = (from + k) % rows.length
    if (rows[i].sets.length > 0 && !exerciseDone(rows[i].sets)) return i
  }
  return -1
}

// setProgress summed over the session.
export function sessionProgress(exercises: { sets: Tickable[] }[]): { done: number; total: number } {
  return exercises.reduce(
    (acc, ex) => {
      const p = setProgress(ex.sets ?? [])
      return { done: acc.done + p.done, total: acc.total + p.total }
    },
    { done: 0, total: 0 },
  )
}

// Display numbering. The stored set_number stays positional; what a person reads is derived:
// working sets count 1..n skipping warm-ups, and warm-ups count 1..n among themselves.
export function setOrdinals(sets: { is_warmup?: boolean }[]): { warmup: boolean; ordinal: number }[] {
  let warmups = 0
  let working = 0
  return sets.map((s) => (s.is_warmup ? { warmup: true, ordinal: ++warmups } : { warmup: false, ordinal: ++working }))
}

// RPE as the app offers it: 6 to 10 in half steps. A stored value outside this still shows.
export const RPE_CHOICES: readonly number[] = [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10]

// An RPE in the reader's notation (8.5 / 8,5). 0 or absent is unset: empty.
export const formatRpe = (n: number | null | undefined): string => (n ? formatNumber(n, { decimals: 1 }) : '')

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
