import { create } from 'zustand'
import {
  finishRecap, groupOf, isSetSaved, sessionTitle, trackingTypeOf, workoutDay,
  type ActiveSession, type FinishRecap, type ProgressionResult, type SessionPlan, type WeeksHeld,
} from '@lyftr/shared'
import type { RackDay } from '../components/dashboard/week'
import type { PlateColour } from '../components/workouts/gym/art'
import { barSteps } from '../components/workouts/gym/model'
import { withFinished } from './weekOnPhone'

/** A set done, as a plate: a colour an exercise, cream for a new best, pale for a warm-up. */
export interface BarPlate { colour: PlateColour; /** The first of another exercise, or superset. */ apart: boolean }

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
  /** Its place in the plan, from 1. */
  nextDayNumber?: number
  /** A weight was logged, so there is one to fill in next time. */
  weighted: boolean
  clientId: string | null
  /** Known once the server has the workout. */
  workoutId?: number
  /** New bests as the phone counted them; null when it holds no bests to tell by. */
  bests: number | null
  /** This workout's sets as they were done, for the bar. */
  plates: BarPlate[]
  /** The week's rack with this workout on it. */
  week: RackDay[]
  /** The days trained before it; null when the phone holds none, so there is no stack to put a plate on. */
  trained: string[] | null
  /** What the weeks in a row are counted from; null where the phone's data is not in use. */
  weeksHeld: WeeksHeld | null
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

/** The session's done sets in the order they went on, a superset's in turns. */
export function platesOf(session: Pick<ActiveSession, 'exercises'>, bests: ReadonlySet<string>): BarPlate[] {
  const rows = session.exercises
  const colours = new Map<number, PlateColour>()
  const out: BarPlate[] = []
  for (let i = 0; i < rows.length; i = (groupOf(rows, i)?.end ?? i) + 1) {
    barSteps(rows, i).filter((s) => isSetSaved(rows[s.exIdx].sets[s.setIdx], trackingTypeOf(rows[s.exIdx].exercise))).forEach((s, k) => {
      if (!colours.has(s.exIdx)) colours.set(s.exIdx, colours.size % 2 ? 'blue' : 'bright')
      const warmup = rows[s.exIdx].sets[s.setIdx].is_warmup
      out.push({ colour: bests.has(`${s.exIdx}:${s.setIdx}`) ? 'cream' : warmup ? 'pale' : colours.get(s.exIdx)!, apart: k === 0 && out.length > 0 })
    })
  }
  return out
}

export function finishedOf(
  session: ActiveSession, finishedAt: number,
  { week, trained = null, weeksHeld = null, first, bests, bestSets, workoutId, progression }: { week: RackDay[]; trained?: string[] | null; weeksHeld?: WeeksHeld | null; first: boolean; bests: number | null; /** Which sets they are, as "exercise:set". */ bestSets?: ReadonlySet<string>; workoutId?: number; progression?: ProgressionResult },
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
    ...(session.plan?.next_day_number && { nextDayNumber: session.plan.next_day_number }),
    weighted: session.exercises.some((ex) => ex.sets.some((s) => s.completed && !s.is_warmup && (s.actual_weight > 0 || s.target_weight > 0))),
    clientId: session.client_id ?? null,
    bests,
    plates: platesOf(session, bestSets ?? new Set()),
    week: withFinished(week, day, groups),
    trained,
    weeksHeld,
    ...(workoutId !== undefined && { workoutId }),
    ...(progression && { progression }),
  }
}
