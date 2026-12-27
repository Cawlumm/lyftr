import { create } from 'zustand'
import {
  finishRecap, isSetSaved, sessionTitle, trackingTypeOf, workoutDay,
  type ActiveSession, type FinishRecap, type ProgressionResult, type SessionPlan,
} from '@lyftr/shared'
import type { RackDay } from '../components/dashboard/week'
import { withFinished } from './weekOnPhone'

// What the finish page shows, taken from the session before it is cleared. All of it comes from the
// phone, so the page is the same whether or not the server has answered.
export interface Finished {
  /** The account's first workout: the page says so. */
  first: boolean
  name: string
  recap: FinishRecap
  /** The calendar day trained. */
  day: string
  /** The next day of the plan; absent for a workout that was not from one. */
  nextDayName: string | null
  clientId: string | null
  /** Known once the server has the workout. */
  workoutId?: number
  /** New bests as the phone counted them; null when it holds no bests to tell by. */
  bests: number | null
  /** The week's rack with this workout on it. */
  week: RackDay[]
  /** Sets the server suggests as the plan's new targets; absent until it has answered, or when there are none. */
  progression?: ProgressionResult
}

interface FinishedStore {
  finish: Finished | null
  set: (finish: Finished) => void
  /** The server's answer came after the page opened. */
  answered: (answer: { workoutId: number; progression?: ProgressionResult }) => void
  clear: () => void
}

// Handed from Finish to the page, like useWorkoutOutcome; in memory only, so a reload of the page's
// address goes Home.
export const useFinished = create<FinishedStore>((set) => ({
  finish: null,
  set: (finish) => set({ finish }),
  answered: ({ workoutId, progression }) => set((s) => (s.finish ? { finish: { ...s.finish, workoutId, ...(progression && { progression }) } } : s)),
  clear: () => set({ finish: null }),
}))

const nextDayOf = (plan: SessionPlan | undefined) => (typeof plan?.next_day_name === 'string' ? plan.next_day_name : null)

export function finishedOf(
  session: ActiveSession, finishedAt: number,
  { week, first, bests, workoutId, progression }: { week: RackDay[]; first: boolean; bests: number | null; workoutId?: number; progression?: ProgressionResult },
): Finished {
  const day = workoutDay(session)
  const groups = session.exercises
    .map((ex) => ex.sets.filter((s) => !s.is_warmup && isSetSaved(s, trackingTypeOf(ex.exercise))).length)
    .filter((n) => n > 0)
  return {
    first,
    name: sessionTitle(session),
    recap: finishRecap(session, (finishedAt - Date.parse(session.started_at)) / 1000 || 0),
    day,
    nextDayName: nextDayOf(session.plan),
    clientId: session.client_id ?? null,
    bests,
    week: withFinished(week, day, groups),
    ...(workoutId !== undefined && { workoutId }),
    ...(progression && { progression }),
  }
}
