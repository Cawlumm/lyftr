// Made-up training for the test build: twelve weeks of the plan as if it had been followed. It is
// only ever handed to the rules, in memory: nothing here writes, sends or keeps a row.

import type { Program, ProgramExercise, WorkoutExercise } from '../../types'
import { addDays } from '../../utils/dateUtils'
import { planSeconds } from '../../utils/planMinutes'
import { isDayStartable } from '../../utils/programUtils'
import { lighter } from '../step'
import type { Gear, Trained } from '../types'

/** A seeded random, so the same history comes out every time. */
export function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const MADE_UP_WEEKS = 12
/** How long ago the last made-up workout was, with and without the break. */
export const AWAY_DAYS = 35
const FRESH_DAYS = 2
// The first week was done at this share of the plan's weight.
const FIRST_SHARE = 0.85

/** What was done of one lift: never more than the plan asks, so no weight is one nobody planned. */
function doneLift(lift: ProgramExercise, share: number, r: () => number, gear: Gear): WorkoutExercise {
  return {
    exercise_id: lift.exercise_id,
    exercise: lift.exercise,
    rest_seconds: lift.rest_seconds,
    sets: (lift.sets ?? []).map((s, i) => ({
      set_number: i + 1,
      // Now and then a last set falls a repetition short.
      reps: s.target_reps && i === lift.sets.length - 1 && r() < 0.15 ? s.target_reps - 1 : s.target_reps,
      weight: lighter(s.target_weight, share, lift.exercise?.equipment, gear),
      ...(s.target_duration && { duration: s.target_duration }),
    })),
  }
}

/** The plan's days in turn, as often a week as it has them (four at most), over twelve weeks that end
 *  `endedDaysAgo` days before `today`. */
export function madeUpHistory(
  program: Program, today: string, gear: Gear, { away = false, seed = 1 }: { away?: boolean; seed?: number } = {},
): Trained[] {
  const days = (program.days ?? []).filter(isDayStartable)
  if (!days.length) return []
  const r = random(seed)
  const perWeek = Math.min(4, Math.max(2, days.length))
  const count = MADE_UP_WEEKS * perWeek
  const last = addDays(today, -(away ? AWAY_DAYS : FRESH_DAYS))
  return Array.from({ length: count }, (_, i): Trained => {
    const back = count - 1 - i
    const on = addDays(last, -Math.floor((back * 7) / perWeek))
    const day = days[i % days.length]
    const share = FIRST_SHARE + (1 - FIRST_SHARE) * Math.min(1, i / (count * 0.8))
    return {
      started_at: `${on}T17:00:00Z`,
      tz_offset_minutes: 0,
      program_id: program.id,
      program_day_id: day.id,
      duration: Math.round(planSeconds(day.exercises) * (0.95 + r() * 0.2)),
      exercises: day.exercises.map((l) => doneLift(l, share, r, gear)),
    }
  })
}
