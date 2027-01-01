// A goal session is an ordinary workout in the ordinary workout store. This starts one, ticks its
// sets and finishes it; leaving, a killed app, rest and uploading are the workout's own.
import { blankSessionSet, todayStr, weekStartOf, workoutDay, type ActiveSessionExercise, type Exercise } from '@lyftr/shared'
import type { Block, Next } from '@lyftr/shared/src/pro/goals/next'
import { TIMED, type Goal, type Move } from '@lyftr/shared/src/pro/goals/plans'
import type { Trained } from '@lyftr/shared/src/pro/types'
import { finishWorkout } from '../../lib/finishWorkout'
import { useFinished } from '../../lib/finished'
import { useWorkoutOutbox, useWorkoutSession } from '../../lib/lyftr'
import { applyRestOnToggle } from '../../lib/restOnSetToggle'
import { earnedNow, moveOfKept, queuedWorkout } from './data'
import { ensureExercises } from './exercises'
import { hasPicture } from './gear'
import type { Gear } from './rewards'
import { keep, settle, useGoalStore, type Kept } from './store'

export type Started = 'session' | 'running' | 'offline'

/** What each set of each move was, the last time a goal session had it. */
export function lastOf(kept: Pick<Kept, 'exercises' | 'states'>, workouts: readonly Trained[]): Partial<Record<Move, number[]>> {
  const moveOf = moveOfKept(kept.exercises)
  const starts = new Set(Object.values(kept.states).flatMap((s) => s.sessions ?? []).map((s) => Date.parse(s.started_at)))
  const last: Partial<Record<Move, number[]>> = {}
  const oldestFirst = workouts.filter((w) => starts.has(Date.parse(w.started_at))).sort((a, b) => workoutDay(a).localeCompare(workoutDay(b)) || Date.parse(a.started_at) - Date.parse(b.started_at))
  for (const w of oldestFirst) {
    for (const e of w.exercises ?? []) {
      const move = moveOf(e)
      if (!move) continue
      const values = (e.sets ?? []).map((s) => (TIMED.includes(move) ? s.duration : s.reps) ?? 0).filter((v) => v > 0)
      if (values.length) last[move] = values
    }
  }
  return last
}

function row(block: Block, kept: Kept): ActiveSessionExercise {
  const exercise = kept.exercises[block.move]!
  const timed = TIMED.includes(block.move)
  return {
    exercise_id: exercise.id,
    exercise,
    notes: '',
    rest_seconds: block.rest,
    own_numbers: true,
    sets: block.sets.map((target, i) => ({
      ...blankSessionSet(i + 1),
      ...(timed
        ? { target_duration: target.seconds }
        // A lowering's seconds go on the set as they are: its ladder reads them.
        : { target_reps: target.reps ?? 0, actual_reps: target.reps ?? 0, ...(target.seconds && { duration: target.seconds }) }),
    })),
  }
}

/** Whether the workout that is running is the goal session last started. */
export const isOurs = (kept: Pick<Kept, 'running'>, startedAt: string | undefined) => !!startedAt && kept.running?.started_at === startedAt

/** Where the workout that is running goes on: a goal's session on its own screen, whichever goal's. */
export const runningPlace = (): '/goal-session' | '/workouts/active' =>
  (isOurs(useGoalStore.getState(), useWorkoutSession.getState().session?.started_at) ? '/goal-session' : '/workouts/active')

type Planned = Pick<Extract<Next, { kind: 'session' }>, 'step' | 'blocks' | 'move'> & { practice?: true }

/** What each move asks, kept with the session: a miss is read from it. */
const askedOf = (blocks: readonly Block[]) =>
  Object.fromEntries(blocks.map((b) => [b.move, b.sets.map((s) => (TIMED.includes(b.move) ? s.seconds : s.reps) ?? 0)]))

type Entry = NonNullable<NonNullable<Kept['states'][Goal]>['sessions']>[number]

function amend(change: (entry: Entry) => Entry): void {
  const { running, states } = useGoalStore.getState()
  const state = running && states[running.goal]
  if (!running || !state) return
  const sessions = (state.sessions ?? []).map((s) => (s.started_at === running.started_at ? change(s) : s))
  keep({ states: { ...states, [running.goal]: { ...state, sessions } } })
}

/** Singles stopped where one slowed: that was what was asked, not a session left early. */
export function stoppedAt(move: Move, sets: number): void {
  amend((s) => ({ ...s, asked: { ...s.asked, [move]: s.asked?.[move]?.slice(0, sets) ?? [] } }))
}

/** The rest of a push-up goes on the knees, with their own numbers where they have some. */
export function kneel(exIdx: number, move: Move, knees: Exercise, targets?: readonly number[]): void {
  const store = useWorkoutSession.getState()
  if (store.swapExercise(exIdx, knees) === null || !targets) return
  useWorkoutSession.getState().session!.exercises[exIdx]?.sets.forEach((set, i) => {
    const reps = targets[i] ?? targets[targets.length - 1]
    if (set.completed) return
    useWorkoutSession.getState().updateSet(exIdx, i, 'target_reps', reps)
    useWorkoutSession.getState().updateSet(exIdx, i, 'actual_reps', reps)
  })
  amend((s) => {
    const { [move]: _, ...asked } = s.asked ?? {}
    return { ...s, asked: { ...asked, knee_pushup: [...targets] } }
  })
}

export async function startGoalSession(goal: Goal, next: Planned, name: string, workouts: readonly Trained[]): Promise<Started> {
  const running = () => useWorkoutSession.getState().session
  if (running()) {
    const kept = useGoalStore.getState()
    // Another goal's session is another workout: it is not what was asked for.
    return isOurs(kept, running()!.started_at) && kept.running!.goal === goal ? 'session' : 'running'
  }
  try {
    await ensureExercises(goal)
  } catch {
    return 'offline'
  }
  if (running()) return 'running'
  const kept = useGoalStore.getState()
  const state = kept.states[goal]
  if (!state) return 'offline'
  useWorkoutSession.getState().startSession(name, next.blocks.map((b) => row(b, kept)))
  const started_at = running()!.started_at
  keep({
    states: {
      ...kept.states,
      [goal]: {
        ...state,
        sessions: [...(state.sessions ?? []), {
          started_at, step: next.step,
          ...(next.practice
            ? { practice: true as const }
            : { asked: askedOf(next.blocks) }),
        }],
      },
    },
    running: {
      goal, step: next.step, started_at, blocks: next.blocks, last: lastOf(kept, workouts),
      ...(next.move && { move: { to: next.move.to, day: workoutDay(running()!) } }),
      ...(next.practice && { practice: true as const }),
    },
    // What this week is planned at, as it is today; a change in the week only lowers it.
    ...(!next.practice && { planned: { ...kept.planned, [weekStartOf(todayStr())]: Math.min(kept.planned[weekStartOf(todayStr())] ?? 3, kept.days ?? 3) as 2 | 3 } }),
  })
  return 'session'
}

/** The mark that a person answered for this set here. Only these can pass a test: a set ticked on the
 *  ordinary workout screen saves its target whether or not it was done. */
function confirm(move: Move, value: number, timed: boolean, seconds: number | undefined): void {
  const { running, states } = useGoalStore.getState()
  const state = running && states[running.goal]
  if (!running || !state || running.practice) return
  const entry = timed ? { move, seconds: value } : { move, reps: value, ...(move === 'lowering' && seconds && { seconds }) }
  const sessions = (state.sessions ?? []).map((s) => (s.started_at === running.started_at ? { ...s, confirmed: [...(s.confirmed ?? []), entry] } : s))
  keep({ states: { ...states, [running.goal]: { ...state, sessions } } })
}

/** A set done, with what was clean: repetitions, or seconds. None leaves the set out. */
export function tickGoalSet(exIdx: number, setIdx: number, move: Move, value: number, timed: boolean, spare: boolean): void {
  const store = useWorkoutSession.getState()
  if (value <= 0) {
    store.removeSet(exIdx, setIdx)
    return
  }
  store.updateSet(exIdx, setIdx, timed ? 'duration' : 'actual_reps', value)
  // "Four or more left", as effort.
  if (spare) store.setRpe(exIdx, setIdx, 6)
  confirm(move, value, timed, useWorkoutSession.getState().session?.exercises[exIdx]?.sets[setIdx]?.duration)
  applyRestOnToggle(exIdx, setIdx)
}

const queued = () => useWorkoutOutbox.getState().entries.map(queuedWorkout)

const earnedGear = () => {
  const kept = useGoalStore.getState()
  return earnedNow(kept, [...kept.seen, ...queued()], todayStr()).gear
}

/** Finishes the goal workout with what was ticked, and says which thing has its screen now: one at
 *  most, and only one there is a picture of. */
export async function finishGoalSession(): Promise<{ gear?: Gear; practice?: boolean }> {
  const session = useWorkoutSession.getState().session
  if (!session) return {}
  if (!session.exercises.some((e) => e.sets.some((s) => s.completed))) {
    useWorkoutSession.getState().cancelSession()
    return {}
  }
  // Nothing waits for the server here: the workout is on the phone, and goes up behind the next page.
  await finishWorkout(undefined, 0)
  settle([session])
  // Held with the others, so that it still counts once it has left the queue.
  const entry = useWorkoutOutbox.getState().entries.find((e) => e.client_id === session.client_id)
  if (entry) keep({ seen: [...useGoalStore.getState().seen, queuedWorkout(entry)] })
  // Its finish page is not shown, so it is put away here.
  useFinished.getState().clear()
  useWorkoutSession.getState().cancelSession()
  return { practice: useGoalStore.getState().running?.practice, gear: earnedGear().find((g) => hasPicture(g) && !useGoalStore.getState().told.includes(g)) }
}
