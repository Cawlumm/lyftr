import type { ActiveSession } from '../types'
import { isSetSaved } from '../stores/workoutSession'
import { trackingTypeOf } from './trackingType'
import { setProgress } from './workoutSets'

export interface FinishRecap {
  exercises: number
  sets: number
  /** Every set the session held, done or not. */
  planned: number
  /** Whole minutes; 0 is "under a minute". */
  minutes: number
  /** all: every set done. most: at least half. some: less, which the screen says as a start. */
  share: 'all' | 'most' | 'some'
  /** A planned set left out, or done for fewer reps or less weight than asked. */
  missed: boolean
}

// What the finish screen says about a session, counted from the sets that are really saved.
// Warm-ups count only when nothing else was done.
export function finishRecap(session: Pick<ActiveSession, 'exercises'>, elapsedSeconds: number): FinishRecap {
  let exercises = 0
  let sets = 0
  let warmups = 0
  let planned = 0
  let short = false
  for (const ex of session.exercises) {
    const saved = (ex.sets ?? []).filter((s) => isSetSaved(s, trackingTypeOf(ex.exercise)))
    const working = saved.filter((s) => !s.is_warmup).length
    if (saved.length > 0) exercises++
    sets += working
    warmups += saved.length - working
    planned += setProgress(ex.sets ?? []).total
    short ||= saved.some((s) => !s.is_warmup && (s.actual_reps < (s.target_reps ?? 0) || s.actual_weight < (s.target_weight ?? 0)))
  }
  const share = planned === 0 || sets >= planned ? 'all' : sets * 2 >= planned ? 'most' : 'some'
  return { exercises, sets: sets || warmups, planned, minutes: Math.round(Math.max(0, elapsedSeconds) / 60), share, missed: short || sets < planned }
}

// A workout left open: past this since the last set was ticked, "now" is not when it ended.
export const LEFT_OPEN_MS = 90 * 60_000

/** When a workout left open really ended (epoch ms): its last ticked set and that set's rest, or when the person said to go on, if that was later. Null
 *  for one still going, and for one whose sets carry no time: it ends now, as ever. */
export function leftOpenEnd(
  session: Pick<ActiveSession, 'exercises' | 'resumed_at'>,
  rest: { rest_enabled?: boolean; rest_seconds_default?: number },
  now = Date.now(),
): number | null {
  let last = 0
  let seconds = 0
  for (const ex of session.exercises) {
    for (const s of ex.sets ?? []) {
      if (!s.completed || !s.done_at || s.done_at <= last) continue
      last = s.done_at
      seconds = rest.rest_enabled === false ? 0 : ex.rest_seconds ?? rest.rest_seconds_default ?? 90
    }
  }
  // Told to go on since: what came before is no end any more.
  if (session.resumed_at && session.resumed_at > last) { last = session.resumed_at; seconds = 0 }
  return last && now - last > LEFT_OPEN_MS ? Math.min(now, last + seconds * 1000) : null
}
