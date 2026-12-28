import type { ProgramDay } from '../types'

// What a set takes to do, and what it takes to get to the next exercise and set it up. Rests are the
// plan's own; the last one is counted too, which stands for the odd longer one.
const SET_SECONDS = 40
const CHANGEOVER_SECONDS = 60
const REST_SECONDS = 90
const STEP = 5

/** About how long a planned day takes, in minutes, to the nearest five: it is said with "about". */
export function planMinutes(day: Pick<ProgramDay, 'exercises'>): number {
  const seconds = (day.exercises ?? []).reduce((sum, ex) => {
    const rest = ex.rest_seconds ?? REST_SECONDS
    return sum + CHANGEOVER_SECONDS + (ex.sets ?? []).reduce((n, s) => n + Math.max(SET_SECONDS, s.target_duration ?? 0) + rest, 0)
  }, 0)
  return seconds === 0 ? 0 : Math.max(STEP, Math.round(seconds / 60 / STEP) * STEP)
}
