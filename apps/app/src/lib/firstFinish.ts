import { create } from 'zustand'
import { finishRecap, workoutDay, type ActiveSession, type FinishRecap, type SessionPlan } from '@lyftr/shared'

// What the "First workout done" screen shows, taken from the session before it is cleared. All of it
// comes from the phone, so the screen is the same whether or not the server has answered.
export interface FirstFinish {
  recap: FinishRecap
  /** The calendar day trained. */
  day: string
  /** The next day of the plan; absent for a workout that was not from one. */
  nextDayName: string | null
  clientId: string | null
}

interface FirstFinishStore {
  finish: FirstFinish | null
  set: (finish: FirstFinish) => void
  clear: () => void
}

// Handed from Finish to the screen, like useWorkoutOutcome; in memory only, so a reload of the
// screen's address goes Home.
export const useFirstFinish = create<FirstFinishStore>((set) => ({
  finish: null,
  set: (finish) => set({ finish }),
  clear: () => set({ finish: null }),
}))

const nextDayOf = (plan: SessionPlan | undefined) => (typeof plan?.next_day_name === 'string' ? plan.next_day_name : null)

export const firstFinishOf = (session: ActiveSession, finishedAt: number): FirstFinish => ({
  recap: finishRecap(session, (finishedAt - Date.parse(session.started_at)) / 1000 || 0),
  day: workoutDay(session),
  nextDayName: nextDayOf(session.plan),
  clientId: session.client_id ?? null,
})
