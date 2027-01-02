// What the rules read, and what they say: the finished workouts (queued ones included) and today.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { addDays, todayStr, utcOffsetMinutes, weekStartOf, workoutDay, type OutboxEntry, type WorkoutExercise } from '@lyftr/shared'
import { nextFor, type GoalState, type GoalWorkout, type Input, type Next } from '@lyftr/shared/src/pro/goals/next'
import type { Goal, Move } from '@lyftr/shared/src/pro/goals/plans'
import type { Trained } from '@lyftr/shared/src/pro/types'
import { client, useAuthStore, useServerStore, useWorkoutOutbox } from '../../lib/lyftr'
import { pendingAsWorkout, useCurrentServerUrl, usePendingUploads } from '../../lib/pendingUploads'
import { useOnNewDay } from '../../lib/newDay'
import { factsOf } from './entrances'
import { earned, GEAR, type Earned } from './rewards'
import { keep, settle, syncGoals, useGoalKept, useGoalStore, type Kept } from './store'

/** A workout still waiting to upload is the newer copy of itself. */
export const queuedWorkout = (e: OutboxEntry): GoalWorkout => ({ ...pendingAsWorkout(e), changed_at: e.queued_at })

/** Which move an exercise of this account is: the one this phone logs it as, or any another does. */
export function moveOfKept(exercises: Kept['exercises'], uids: Kept['uids'] = useGoalStore.getState().uids): (e: WorkoutExercise) => Move | undefined {
  const byId = new Map(Object.entries(exercises).map(([move, ex]) => [ex.id, move as Move]))
  return (e) => byId.get(e.exercise_id) ?? (e.exercise?.uid ? uids[e.exercise.uid]?.move : undefined)
}

// Every goal workout, the one before each (for coming back) and the last two weeks (for rest days).
function needed(all: readonly Trained[], states: Kept['states'], today: string): Trained[] {
  const starts = new Set(Object.values(states).flatMap((s) => s.sessions ?? []).map((s) => Date.parse(s.started_at)))
  const sorted = [...all].sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at))
  const since = addDays(today, -14)
  return sorted.filter((w, i) => starts.has(Date.parse(w.started_at))
    || (!!sorted[i + 1] && starts.has(Date.parse(sorted[i + 1].started_at)))
    || workoutDay(w) >= since)
}

// A page of workouts, and the most read back for one goal's sessions.
const PAGE = 100
const PAGES = 20

/** The latest workouts, and as many pages further back as the first goal workout takes. */
async function readBack(states: Kept['states']) {
  const listed = (await client.workoutAPI.list({ limit: PAGE })) ?? []
  const first = Math.min(...Object.values(states).flatMap((s) => (s.sessions ?? []).map((x) => Date.parse(x.started_at))))
  for (let page = 1; page < PAGES && listed.length === page * PAGE && Date.parse(listed[listed.length - 1].started_at) > first; page++) {
    listed.push(...((await client.workoutAPI.list({ limit: PAGE, offset: page * PAGE })) ?? []))
  }
  return listed
}

/** Reads the workouts again and keeps what the rules need. Without a network the kept ones stand. */
export async function readWorkouts(): Promise<void> {
  // The account's goals first, so that the workouts they need are kept.
  await syncGoals()
  const { owner, states } = useGoalStore.getState()
  try {
    const listed = await readBack(states)
    if (useGoalStore.getState().owner !== owner) return
    const serverUrl = useServerStore.getState().serverUrl
    const userId = useAuthStore.getState().user?.id
    const queued = useWorkoutOutbox.getState().entries.filter((e) => e.server_url === serverUrl && e.user_id === userId).map(queuedWorkout)
    const moveOf = moveOfKept(useGoalStore.getState().exercises)
    const facts = factsOf([...listed, ...queued], useGoalStore.getState().facts, (e) => {
      const move = moveOf(e)
      return move === 'floor_pushup' || move === 'pullup' ? move : undefined
    })
    keep({ seen: needed(listed, states, todayStr()), facts })
    record(earnedNow(useGoalStore.getState(), [...useGoalStore.getState().seen, ...queued], todayStr()), useGoalStore.getState(), [...useGoalStore.getState().seen, ...queued])
  } catch {
    // An error is not an empty history.
  }
}

export interface GoalData extends Kept {
  ready: boolean
  unsaved: boolean
  state?: GoalState
  next?: Next
  /** What the rules were asked with, for what else they answer: practice and jumping ahead. */
  input?: Input
  /** The kept workouts and the ones still waiting to upload. */
  workouts: Trained[]
  earned: Earned
  today: string
}

export const othersOf = (states: Kept['states'], goal: Goal) => Object.values(states).filter((s) => s.goal !== goal)

/** The goals whose last test is passed, as far as these workouts say. */
function reachedIn(kept: Pick<Kept, 'states' | 'exercises'>, workouts: readonly Trained[], today: string): Goal[] {
  const moveOf = moveOfKept(kept.exercises)
  return Object.values(kept.states).filter((state) => nextFor({ state: state!, workouts, today, moveOf, now: new Date().toISOString(), tz_offset_minutes: utcOffsetMinutes() }).kind === 'reached').map((s) => s!.goal)
}

/** What is earned: what was stored, and what these workouts say besides. */
export function earnedNow(kept: Pick<Kept, 'states' | 'exercises' | 'planned' | 'won'>, workouts: readonly Trained[], today: string): Earned {
  const states = Object.values(kept.states) as GoalState[]
  const reached = [...new Set([...kept.won.reached, ...reachedIn(kept, workouts, today)])]
  const now = earned(states, workouts, reached, kept.planned)
  const plates = new Map([...now.plates.map((p) => `${p.goal}-${p.step}`), ...kept.won.plates].map((id) => {
    const at = id.lastIndexOf('-')
    return [id, { goal: id.slice(0, at) as Goal, step: Number(id.slice(at + 1)) }]
  }))
  return { gear: GEAR.filter((g) => now.gear.includes(g) || kept.won.gear.includes(g)), plates: [...plates.values()].sort((a, b) => a.step - b.step) }
}

/** Stores what is earned and not stored yet. */
function record(now: Earned, kept: Pick<Kept, 'states' | 'exercises' | 'won'>, workouts: readonly Trained[]): void {
  const add = (held: readonly string[], more: readonly string[]) => [...new Set([...held, ...more])].sort()
  const won = {
    gear: add(kept.won.gear, now.gear),
    plates: add(kept.won.plates, now.plates.map((p) => `${p.goal}-${p.step}`)),
    reached: add(kept.won.reached, reachedIn(kept, workouts, todayStr())) as Goal[],
  }
  const held = useGoalStore.getState().won
  if (won.gear.length > held.gear.length || won.plates.length > held.plates.length || won.reached.length > held.reached.length) keep({ won })
}

export function useGoalData(): GoalData {
  const kept = useGoalKept()
  const serverUrl = useCurrentServerUrl()
  const pending = usePendingUploads()
  const [today, setToday] = useState(() => todayStr())
  const look = useCallback(() => {
    setToday(todayStr())
    void readWorkouts()
  }, [])
  useFocusEffect(look)
  useOnNewDay(look)
  // One that has just gone up is read back.
  const waiting = useRef(pending.length)
  useEffect(() => {
    if (pending.length < waiting.current) void readWorkouts()
    waiting.current = pending.length
  }, [pending.length])
  // A goal workout finished anywhere, the ordinary workout screen included, is seen here.
  useEffect(() => { settle([...kept.seen, ...pending.map(queuedWorkout)]) }, [kept.seen, kept.running, pending])
  return useMemo(() => {
    const queued = pending.filter((e) => e.server_url === serverUrl).map(queuedWorkout)
    const workouts: Trained[] = [...kept.seen, ...queued]
    const state = kept.current ? kept.states[kept.current] : undefined
    const input = state ? { state, workouts, today, moveOf: moveOfKept(kept.exercises), others: othersOf(kept.states, state.goal), now: new Date().toISOString(), tz_offset_minutes: utcOffsetMinutes() } : undefined
    let next = input && nextFor(input)
    // Reached once is reached, also where the workouts that proved it are no longer read.
    if (next && kept.current && kept.won.reached.includes(kept.current)) next = { kind: 'reached', free: next.free }
    return { ...kept, state, input, next, workouts, earned: earnedNow(kept, workouts, today), today }
  }, [kept, pending, serverUrl, today])
}

/** Whether the climb has a step passed, or the goal reached, to tell. */
export const isWin = (next: Next | undefined): boolean =>
  next?.kind === 'reached' || (next?.kind === 'session' && next.suggestions.some((s) => s.code === 'move_up'))

/** The day of each goal workout in the week that is running, every goal counted. */
export function sessionDaysThisWeek(data: Pick<GoalData, 'states' | 'workouts' | 'today'>): string[] {
  const starts = new Set(Object.values(data.states).flatMap((s) => s.sessions ?? []).filter((s) => !s.practice).map((s) => Date.parse(s.started_at)))
  const week = weekStartOf(data.today)
  const mine = new Map(data.workouts.filter((w) => starts.has(Date.parse(w.started_at)) && weekStartOf(workoutDay(w)) === week).map((w) => [Date.parse(w.started_at), workoutDay(w)]))
  return [...mine.values()]
}

/** Weeks in a row with a goal workout; the running week does not break the row before it has one. */
export function weeksInARow(data: Pick<GoalData, 'states' | 'workouts' | 'today'>): number {
  const starts = new Set(Object.values(data.states).flatMap((s) => s.sessions ?? []).filter((s) => !s.practice).map((s) => Date.parse(s.started_at)))
  const weeks = new Set(data.workouts.filter((w) => starts.has(Date.parse(w.started_at))).map((w) => weekStartOf(workoutDay(w))))
  let week = weekStartOf(data.today)
  if (!weeks.has(week)) week = addDays(week, -7)
  let n = 0
  while (weeks.has(week)) { n++; week = addDays(week, -7) }
  return n
}
