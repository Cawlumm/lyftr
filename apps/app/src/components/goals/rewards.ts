// What a person has earned, worked out from their goal workouts and nothing else, so it can be
// neither lost nor earned twice. Only what the mascot wears is stored.
import { addDays, daysBetween, weekStartOf, workoutDay } from '@lyftr/shared'
import type { GoalState } from '@lyftr/shared/src/pro/goals/next'
import { PLANS, type Goal } from '@lyftr/shared/src/pro/goals/plans'
import type { Trained } from '@lyftr/shared/src/pro/types'

export const GEAR = ['headband', 'belt', 'medal', 'patch', 'bag'] as const
export type Gear = (typeof GEAR)[number]

/** Days without any workout after which coming back earns the patch. */
export const AWAY_DAYS = 14

/** The first step of the second half: a goal workout there is halfway. */
export const halfwayStep = (goal: Goal): number => Math.floor(PLANS[goal].length / 2) + 1

/** Weeks in a row with the planned goal sessions that earn the bag. */
export const BAG_WEEKS = 3

/** The sessions planned in each week that had one, by the week's Monday, as they were planned then. */
export type Planned = Record<string, 2 | 3>

/** Whether there are BAG_WEEKS weeks running that each had what was planned for it. A week belongs
 *  to a workout by the workout's own day. */
function keptWeeks(days: readonly string[], planned: Planned): boolean {
  const had = new Map<string, number>()
  for (const day of days) had.set(weekStartOf(day), (had.get(weekStartOf(day)) ?? 0) + 1)
  const full = (week: string) => (had.get(week) ?? 0) >= (planned[week] ?? 3)
  return [...had.keys()].some((first) => Array.from({ length: BAG_WEEKS }, (_, i) => addDays(first, 7 * i)).every(full))
}

export interface Plate { goal: Goal; step: number }

/** How many of a goal's plates are the person's, from the first up: every step below the highest
 *  they have stood on, whether they passed it, jumped over it with a try or started above it, and
 *  all of them once the goal is reached. Stepping back takes none away. */
function platesOf(state: GoalState, reached: boolean): number {
  if (reached) return PLANS[state.goal].length
  return Math.max(state.start, ...state.moves.map((m) => m.to)) - 1
}

export interface Earned {
  gear: Gear[]
  plates: Plate[]
}

/** `reached` are the goals whose last test is passed, as the rules say it (nextFor). */
export function earned(states: readonly GoalState[], workouts: readonly Trained[], reached: readonly Goal[], planned: Planned = {}): Earned {
  const all = [...workouts].sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at))
  const at = new Map(all.map((w, i) => [Date.parse(w.started_at), i]))
  const gear = new Set<Gear>()
  const plates: Plate[] = []
  // The day of each planned session, once however many copies; practice is not one.
  const trained = new Map<number, string>()
  for (const state of states) {
    const done = (state.sessions ?? []).filter((s) => at.has(Date.parse(s.started_at)))
    for (const s of done) {
      gear.add('headband')
      if (s.step >= halfwayStep(state.goal)) gear.add('belt')
      const i = at.get(Date.parse(s.started_at))!
      if (!s.practice) trained.set(Date.parse(s.started_at), workoutDay(all[i]))
      // A second copy of the same workout (saved and still queued) is not the one before it.
      const before = all.slice(0, i).reverse().find((w) => Date.parse(w.started_at) !== Date.parse(all[i].started_at))
      if (before && daysBetween(workoutDay(before), workoutDay(all[i])) >= AWAY_DAYS) gear.add('patch')
    }
    const finished = reached.includes(state.goal)
    if (finished) gear.add('medal')
    for (let step = 1; step <= platesOf(state, finished); step++) plates.push({ goal: state.goal, step })
  }
  if (keptWeeks([...trained.values()], planned)) gear.add('bag')
  return { gear: GEAR.filter((g) => gear.has(g)), plates: plates.sort((a, b) => a.step - b.step) }
}
