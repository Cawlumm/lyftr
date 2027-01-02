import type { ProgramDay } from '../types'

// What a set takes to do, and what it takes to get to the next exercise and set it up. Rests are the
// plan's own; the last one is counted too, which stands for the odd longer one.
const SET_SECONDS = 40
const CHANGEOVER_SECONDS = 60
const REST_SECONDS = 90
const STEP = 5
// What a kilometre takes where the plan gives a distance and no time: an easy run.
const KM_SECONDS = 360

/** One exercise, planned or logged: a logged set says `duration` where a planned one says
 *  `target_duration`. */
export interface TimedLift {
  rest_seconds?: number
  superset_group?: number | null
  sets?: readonly { target_duration?: number; duration?: number; target_distance?: number; distance?: number }[]
}

/** The one model of how long lifts take, in seconds. Lifts done in turns rest once a round, after the
 *  last one that has a set in it, as a workout does (`roundRest`). */
export function planSeconds(lifts: readonly TimedLift[]): number {
  let total = 0
  for (let i = 0; i < lifts.length;) {
    const group = lifts[i].superset_group ?? null
    let j = i + 1
    while (group !== null && j < lifts.length && lifts[j].superset_group === group) j++
    const rounds: number[] = []
    for (const lift of lifts.slice(i, j)) {
      total += CHANGEOVER_SECONDS
      ;(lift.sets ?? []).forEach((s, round) => {
        const time = s.target_duration || s.duration || (((s.target_distance || s.distance) ?? 0) / 1000) * KM_SECONDS
        total += Math.max(SET_SECONDS, time)
        rounds[round] = lift.rest_seconds ?? REST_SECONDS
      })
    }
    total += rounds.reduce((n, rest) => n + rest, 0)
    i = j
  }
  return total
}

/** About how long a planned day takes, in minutes, to the nearest five: it is said with "about". */
export function planMinutes(day: Pick<ProgramDay, 'exercises'>): number {
  const seconds = planSeconds(day.exercises ?? [])
  return seconds === 0 ? 0 : Math.max(STEP, Math.round(seconds / 60 / STEP) * STEP)
}
