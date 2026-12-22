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
}

// What the finish screen says about a session, counted from the sets that are really saved.
// Warm-ups count only when nothing else was done.
export function finishRecap(session: Pick<ActiveSession, 'exercises'>, elapsedSeconds: number): FinishRecap {
  let exercises = 0
  let sets = 0
  let warmups = 0
  let planned = 0
  for (const ex of session.exercises) {
    const saved = (ex.sets ?? []).filter((s) => isSetSaved(s, trackingTypeOf(ex.exercise)))
    const working = saved.filter((s) => !s.is_warmup).length
    if (saved.length > 0) exercises++
    sets += working
    warmups += saved.length - working
    planned += setProgress(ex.sets ?? []).total
  }
  const share = planned === 0 || sets >= planned ? 'all' : sets * 2 >= planned ? 'most' : 'some'
  return { exercises, sets: sets || warmups, planned, minutes: Math.round(Math.max(0, elapsedSeconds) / 60), share }
}
