// Goal plans, per account. This phone keeps all of it, through sign-out. What a person earned, chose
// and answered is also kept with the account (`client.keptAPI`, pro/goals/kept.ts), so a new phone
// gets it back. What belongs to this phone alone stays here: the reminder, the running session, the
// half-answered questions and what a screen has shown.
import { useEffect } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { todayStr, type Exercise } from '@lyftr/shared'
import { CHOICES, changedDocs, docsOf, isPlate, keptOf, QUIET, readable, readsChoice, UNCHOSEN, unchosen, type ExerciseName, type KeptDoc, type SyncedGoals, type Won } from '@lyftr/shared/src/pro/goals/kept'
import { nextMove, numbered } from '@lyftr/shared/src/pro/goals/moves'
import type { Block, GoalState } from '@lyftr/shared/src/pro/goals/next'
import { isGoal, isStep, type Goal, type Move } from '@lyftr/shared/src/pro/goals/plans'
import type { Answer } from '@lyftr/shared/src/pro/goals/start'
import type { Trained } from '@lyftr/shared/src/pro/types'
import { client, useAuthStore, useServerStore } from '../../lib/lyftr'
import { onReceived } from '../../lib/received'
import { goalsKey as keyOf } from '../../lib/goalsStorage'
import { shopOwner } from '../../shop'
import type { Entry, Facts } from './entrances'
import { findListed, sameName } from './listed'
import type { Gear, Planned } from './rewards'
import type { Shown } from './walk'

/** The goal workout last started: what the one-set screen needs and the workout itself cannot hold. */
export interface Running {
  goal: Goal
  step: number
  started_at: string
  blocks: Block[]
  /** A step the rules move to with this session (time away). Recorded once the workout is finished. */
  move?: { to: number; day: string }
  /** A finished step done again: it asks nothing and decides nothing. */
  practice?: true
  /** What each set of a move was last time, for "Last time you did". */
  last: Partial<Record<Move, number[]>>
}

/** Where the questions before a goal's first session stand, so they are picked up on the same one. */
export interface Intro {
  goal: Goal
  page: string
  answers: Answer[]
  /** How many push-ups was asked before the questions (the pop-up), so it is not asked again. */
  asked?: true
}

export type Why = 'strong' | 'keepUp' | 'look' | 'fun' | 'other'

export interface Kept {
  intro: Intro | null
  why: Why | null
  days: 2 | 3 | null
  /** Wants to be reminded, on the phone only. */
  remind: boolean | null
  /** The clock time of the reminder, HH:MM. */
  remindAt: string
  /** The moment it was last switched on or a goal begun: nothing is looked for before it. */
  remindSince: { day: string; time: string } | null
  /** Weeks in a row he cheers for. Nothing is lost by missing it. */
  aim: 2 | 4 | 8 | null
  /** The page that says the free week has started was shown. */
  freeTold: boolean
  /** Sessions planned, week by week (its Monday), for the bag. */
  planned: Planned
  current: Goal | null
  states: Partial<Record<Goal, GoalState>>
  /** The exercise each move is logged as, on this account. */
  exercises: Partial<Record<Move, Exercise>>
  /** Every exercise any phone of the account logs a move as (pro/goals/kept.ts). */
  uids: SyncedGoals['uids']
  /** What was earned, which only grows. */
  won: Won
  running: Running | null
  /** The workouts last read that the rules need, for a phone with no network. */
  seen: Trained[]
  /** The step the mascot last stood on, so he can hop to the new one. */
  stood: Partial<Record<Goal, number>>
  /** Where the climb last showed him, so that a way up is played once (`walk`). */
  walked: Partial<Record<Goal, Shown>>
  /** The passed step a person chose to stay on: its page is not shown again until something changes. */
  stayed: string | null
  /** "Stay on this step" where it needs sessions closer together: said, until the next session. */
  closer: string | null
  /** Which of the climb's notes have had their turn, since the last session (`ClimbNote`). */
  read: { round: string; ids: string[] } | null
  worn: Gear[]
  /** The things whose own screen he has had. */
  told: Gear[]
  showGear: boolean
  /** What the ways in have shown, and what was put away. */
  entry: Entry
  /** What the workouts last read say, for the ways in; null before the first reading. */
  facts: Facts | null
}

const EMPTY: Kept = {
  ...(UNCHOSEN as Pick<Kept, 'current' | 'why' | 'days' | 'aim' | 'freeTold' | 'worn' | 'showGear' | 'closer' | 'stayed'>),
  intro: null, remind: null, remindAt: '08:00', remindSince: null, planned: {}, states: {}, exercises: {}, uids: {}, won: { gear: [], plates: [], reached: [] },
  running: null, seen: [], stood: {}, walked: {}, read: null, told: [], entry: {}, facts: null,
}

/** `unsaved`: the account refused some of it, which is on this phone only. */
export const useGoalStore = create<Kept & { owner: string | null; ready: boolean; unsaved: boolean }>(() => ({ ...EMPTY, owner: null, ready: false, unsaved: false }))

let loading: { owner: string; done: Promise<void> } | null = null

/** What was written here and the account does not have yet: a document's uid, and when. */
let unsent: Record<string, string> = {}
/** What the account refused, as it was: not sent again until it changes. */
let refused: Record<string, string> = {}
/** The latest time of a write seen, this phone's or another's. */
let seen = 0

/** When a write made now is dated: after every one seen, so that a clock ahead elsewhere does not
 *  stand over it. */
function stamp(): string {
  seen = Math.max(Date.now(), seen + 1)
  return new Date(seen).toISOString()
}

/** How long a phone with nothing of its own waits for the account's before it shows that. */
const FIRST_WAIT_MS = 4000

const write = () => {
  const { owner, ready, unsaved, ...kept } = useGoalStore.getState()
  if (owner) void AsyncStorage.setItem(keyOf(owner), JSON.stringify({ ...kept, states: { ...beyond, ...kept.states }, unsent, refused, seen })).catch(() => {})
}

/** What an earlier build kept, in today's shape: its moves numbered in the order it made them. */
function upToDate(states: Kept['states']): Kept['states'] {
  return Object.fromEntries(Object.entries(states).map(([goal, state]) => [goal, { ...state!, moves: numbered(state!).map(({ n, from, ...m }) => ({ ...m, n, from })) }]))
}

/** Goals a later build kept on this phone: written back as they are, and shown nowhere. */
let beyond: Record<string, GoalState> = {}

/** What this build has of what the phone kept. */
function known(kept: Partial<Kept>): Partial<Kept> {
  const { states, running, intro, won } = kept
  return {
    ...kept,
    ...(states && { states: upToDate(Object.fromEntries(Object.entries(states).flatMap(([goal, state]) => { const s = readable(state!); return s ? [[goal, s]] : [] }))) }),
    ...Object.fromEntries(CHOICES.filter((field) => kept[field] !== undefined && !readsChoice(field, kept[field])).map((field) => [field, UNCHOSEN[field]])),
    ...(running && !(isGoal(running.goal) && isStep(running.goal, running.step)) && { running: null }),
    ...(intro && !isGoal(intro.goal) && { intro: null }),
    ...(won && { won: { ...won, plates: won.plates.filter(isPlate), reached: won.reached.filter(isGoal) } }),
  }
}

/** Reads this account's goals; another's are never shown. */
export function loadGoals(): Promise<void> {
  const owner = shopOwner()
  if (!owner) return Promise.resolve()
  if (loading?.owner !== owner || useGoalStore.getState().owner !== owner) {
    useGoalStore.setState({ ...EMPTY, owner, ready: false, unsaved: false })
    unsent = {}
    refused = {}
    seen = 0
    beyond = {}
    loading = {
      owner,
      done: AsyncStorage.getItem(keyOf(owner)).catch(() => null).then(async (raw) => {
        if (useGoalStore.getState().owner !== owner) return
        let kept: Partial<Kept> & { unsent?: Record<string, string>; refused?: Record<string, string>; seen?: number } = {}
        // What cannot be read is as if nothing was kept.
        try { kept = raw ? JSON.parse(raw) : {} } catch { /* start over */ }
        const { unsent: waiting, refused: turnedDown, seen: latest, ...rest } = kept
        unsent = waiting ?? {}
        refused = turnedDown ?? {}
        seen = latest ?? 0
        beyond = Object.fromEntries(Object.entries(rest.states ?? {}).filter(([, state]) => !readable(state!))) as typeof beyond
        useGoalStore.setState({ ...EMPTY, ...known(rest), ready: !!raw, unsaved: Object.keys(refused).length > 0 })
        const visit = sync()
        if (raw) return
        let wait: ReturnType<typeof setTimeout> | undefined
        await Promise.race([visit, new Promise((done) => { wait = setTimeout(done, FIRST_WAIT_MS) })])
        clearTimeout(wait)
        if (useGoalStore.getState().owner === owner) useGoalStore.setState({ ready: true })
      }),
    }
  }
  return loading.done
}

export function keep(patch: Partial<Kept>): void {
  const before = useGoalStore.getState()
  useGoalStore.setState(patch)
  const after = useGoalStore.getState()
  if (!after.owner || !after.ready) return
  const changed = changedDocs(before, after)
  if (changed.length) {
    const at = stamp()
    for (const doc of changed) unsent[doc.uid] = at
  }
  write()
  if (changed.length) void sync()
}

let visiting: Promise<void> | null = null
let again = false

/** Brings this phone and the account to the same goals. A server without the page, or none in reach,
 *  changes nothing: everything waits here. */
function sync(): Promise<void> {
  if (visiting) {
    again = true
    return visiting
  }
  visiting = (async () => {
    do {
      again = false
      await exchange().catch(() => {})
    } while (again)
  })().finally(() => { visiting = null })
  return visiting
}

export async function syncGoals(): Promise<void> {
  await loadGoals()
  await sync()
}

/** One document a uid, BATCH at a time (the server's limit). */
const BATCH = 50

async function exchange(): Promise<void> {
  const { owner } = useGoalStore.getState()
  if (!owner) return
  const here = () => useGoalStore.getState().owner === owner && shopOwner() === owner
  const listed = await client.keptAPI.list('goal')
  if (!here() || !Array.isArray(listed)) return
  const theirs = new Map(listed.map((d) => [d.uid, d]))
  for (const { edited_at } of listed) seen = Math.max(seen, Date.parse(edited_at ?? '') || 0)
  // A write of this phone's that a later one stands over, which has now been seen.
  for (const [uid, at] of Object.entries(unsent)) if (at < (theirs.get(uid)?.edited_at ?? '')) delete unsent[uid]
  const local = docsOf(useGoalStore.getState())
  const waiting = local.filter((d) => unsent[d.uid]).map((d) => ({ ...d, edited_at: unsent[d.uid] }))
  // Never sent: from before the account kept goals, or from a server that could not.
  const fresh = local.filter((d) => !unsent[d.uid] && !theirs.has(d.uid) && !unchosen(d)).map((d) => ({ ...d, edited_at: QUIET }))
  const { kept, names } = keptOf([...listed, ...waiting, ...fresh])
  take(kept)
  await send([...waiting, ...fresh].filter((d) => refused[d.uid] !== JSON.stringify(d.body)), here)
  if (here()) await find(names, here)
}

/** The server saying no to these documents, which sending them again cannot change. */
const isRefusal = (error: unknown) => [400, 413, 422].includes((error as { response?: { status?: number } })?.response?.status ?? 0)

async function send(out: KeptDoc[], here: () => boolean): Promise<void> {
  for (let i = 0; i < out.length; i += BATCH) await sendLot(out.slice(i, i + BATCH), here)
}

async function sendLot(lot: KeptDoc[], here: () => boolean): Promise<void> {
  if (!here()) return
  let ignored: readonly string[]
  try {
    ignored = (await client.keptAPI.put(lot))?.ignored ?? []
  } catch (error) {
    if (!isRefusal(error)) throw error
    // One at a time, so that one refused does not hold the rest back.
    if (lot.length > 1) {
      for (const d of lot) await sendLot([d], here)
      return
    }
    ignored = []
    if (!here()) return
    refused[lot[0].uid] = JSON.stringify(lot[0].body)
    delete unsent[lot[0].uid]
    useGoalStore.setState({ unsaved: true })
    write()
    return
  }
  if (!here()) return
  for (const d of lot) {
    if (ignored.includes(d.uid)) continue
    delete refused[d.uid]
    if (unsent[d.uid] === d.edited_at) delete unsent[d.uid]
  }
  useGoalStore.setState({ unsaved: Object.keys(refused).length > 0 })
  write()
}

/** Lays what the account says over what is here. Not a change: nothing to send back. */
function take(synced: Partial<SyncedGoals>): void {
  useGoalStore.setState(synced as Partial<Kept>)
  write()
}

/** The exercises other phones log moves as, found here: by uid, and by name only for a move written
 *  without one. */
async function find(names: Partial<Record<Move, ExerciseName>>, here: () => boolean): Promise<void> {
  const wanted = new Map<Move, ((e: Exercise) => boolean)>()
  const asked: Partial<Record<Move, ExerciseName>> = { ...names }
  for (const [uid, { move, name, custom }] of Object.entries(useGoalStore.getState().uids)) {
    asked[move] = { name, custom }
    const before = wanted.get(move)
    wanted.set(move, (e) => e.uid === uid || !!before?.(e))
  }
  for (const [move, { name, custom }] of Object.entries(asked) as [Move, ExerciseName][]) {
    if (useGoalStore.getState().exercises[move]) continue
    const is = wanted.get(move) ?? ((e: Exercise) => !!e.is_custom === custom && sameName(e.catalog_name ?? e.name, name))
    const mine = custom ? { mine: true } : {}
    // Renamed since: the person's own are few enough to look through.
    const found = await findListed({ q: name, ...mine }, is) ?? (custom && wanted.has(move) ? await findListed({ ...mine, limit: 200 }, is) : undefined)
    if (!here()) return
    if (found) take({ exercises: { ...useGoalStore.getState().exercises, [move]: found } })
  }
}

onReceived(() => { void sync() })

export function keepEntry(patch: Partial<Entry>): void {
  keep({ entry: { ...useGoalStore.getState().entry, ...patch } })
}

/** As if no way in had ever been shown: the pop-up, what was put away, the days counted. */
export async function forgetEntrances(): Promise<void> {
  await loadGoals()
  keep({ entry: {} })
}

export function setState(state: GoalState): void {
  keep({ states: { ...useGoalStore.getState().states, [state.goal]: state } })
}

/** A try for a later step, as soon as it is answered. Passed, the climb moves there. */
export function addTry(goal: Goal, to: number, ok: boolean): void {
  const state = useGoalStore.getState().states[goal]
  if (!state) return
  setState({ ...state, tries: [...(state.tries ?? []), { at: new Date().toISOString(), day: todayStr(), to, ok }] })
  if (ok) addMove(goal, to)
}

/** A step accepted, or a new start test (`test`): the rules give a retested step its own work. */
export function addMove(goal: Goal, to: number, test?: true): void {
  const state = useGoalStore.getState().states[goal]
  if (state) setState({ ...state, moves: [...state.moves, nextMove(state, { at: new Date().toISOString(), day: todayStr(), to, ...(test && { test }) })] })
}

/** The workout of the session last started is there, so it was finished: its move now counts. A
 *  session left or discarded leaves none. */
export function settle(workouts: readonly { started_at: string }[]): void {
  const { running, states } = useGoalStore.getState()
  if (!running?.move) return
  const state = states[running.goal]
  if (!state || !workouts.some((w) => Date.parse(w.started_at) === Date.parse(running.started_at))) return
  const { move, ...rest } = running
  keep({ running: rest, states: { ...states, [running.goal]: { ...state, moves: [...state.moves, nextMove(state, { at: running.started_at, day: move.day, to: move.to }, running.started_at)] } } })
}

export function setRow(goal: Goal, row: boolean): void {
  const state = useGoalStore.getState().states[goal]
  if (state) setState({ ...state, row })
}

export function told(gear: Gear): void {
  keep({ told: [...useGoalStore.getState().told.filter((g) => g !== gear), gear] })
}

export function wear(gear: Gear, on: boolean): void {
  const worn = useGoalStore.getState().worn.filter((g) => g !== gear)
  // One piece at a time.
  keep({ worn: on ? [gear] : worn })
}

// Another account's goals leave the screen with its sign-out; they stay on the phone.
useAuthStore.subscribe((now, before) => {
  if (!before.isAuthenticated || now.isAuthenticated) return
  loading = null
  useGoalStore.setState({ ...EMPTY, owner: null, ready: false, unsaved: false })
})

/** The store, read for whoever is signed in. */
export function useGoalKept(): Kept & { ready: boolean; unsaved: boolean } {
  const userId = useAuthStore((s) => s.user?.id)
  const serverUrl = useServerStore((s) => s.serverUrl)
  useEffect(() => { void loadGoals() }, [userId, serverUrl])
  const state = useGoalStore()
  return state.owner === (userId ? `${userId}@${serverUrl}` : null) ? state : { ...EMPTY, ready: false, unsaved: false }
}
