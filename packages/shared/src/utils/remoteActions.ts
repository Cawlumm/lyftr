import type * as types from '../types'
import { elapsedSeconds } from '../stores/workoutSession'
import { roundRest } from './supersets'
import { uuidV4 } from './uuid'
import { nextOpenExercise } from './workoutSets'

// A button outside the app (the lock screen, the Dynamic Island) may be pressed while the app's
// JavaScript is not running. So native code never changes the workout: it writes the press down as
// an action and redraws from a small snapshot. Here is the one reducer that takes actions in, each
// at most once; what native draws is built in activitySnapshot.ts.
// docs/guides/live-activity.md has the whole protocol.

export type RemoteAction =
  | { id: string; seq: number; kind: 'set_done'; session_id: string; set_uid: string; base_rev: number; at: number }
  /**
   * `set_uid` is the set the rest follows, `rest_ends_at` and `rest_duration_sec` the rest as it
   * was at the press: the app drops a rest that has run out, so it may be gone when this is read.
   */
  | { id: string; seq: number; kind: 'rest_add'; session_id: string; rest_id: string; delta_sec: number; set_uid?: string; rest_ends_at?: number; rest_duration_sec?: number; base_rev: number; at: number }
  | { id: string; seq: number; kind: 'rest_skip'; session_id: string; rest_id: string; base_rev: number; at: number }
  /** Takes back the tick that carries `log_id`: a wrong press, undone where it was made. */
  | { id: string; seq: number; kind: 'undo'; session_id: string; log_id: string; base_rev: number; at: number }

/** The rest that is on. `ends_at` is an instant (epoch ms), null while paused. */
export interface RunningRest {
  rest_id: string
  ends_at: number | null
  duration_sec: number
  after_set_uid: string
  paused_remaining_ms?: number
}

export interface RemoteState { session: types.ActiveSession | null; rest: RunningRest | null }

export type RemoteOutcome = 'applied' | 'duplicate' | 'other_session' | 'target_gone' | 'target_done' | 'rest_gone'

/** The id of an action is made from what was drawn, never at random: one drawn button gives one action however often it is pressed or delivered. */
export const remoteActionId = (sessionId: string, renderSeq: number, kind: RemoteAction['kind']): string => `${sessionId}:${renderSeq}:${kind}`

/** The rest a remote tick starts is named after that tick, so native and JavaScript give it the same id without talking. */
export const restIdAfter = (actionId: string): string => `${actionId}:rest`

// Every set has a uid and no two share one. Returns the same array when nothing had to change.
export function ensureSetUids(exercises: types.ActiveSessionExercise[]): types.ActiveSessionExercise[] {
  const seen = new Set<string>()
  let changed = false
  const next = exercises.map((ex) => {
    let touched = false
    const sets = (ex.sets ?? []).map((s) => {
      if (typeof s.uid === 'string' && s.uid && !seen.has(s.uid)) {
        seen.add(s.uid)
        return s
      }
      touched = true
      const uid = uuidV4()
      seen.add(uid)
      return { ...s, uid }
    })
    if (!touched) return ex
    changed = true
    return { ...ex, sets }
  })
  return changed ? next : exercises
}

export function findSetByUid(exercises: types.ActiveSessionExercise[], uid: string | null | undefined): { exIdx: number; setIdx: number } | null {
  if (!uid) return null
  for (let exIdx = 0; exIdx < exercises.length; exIdx++) {
    const setIdx = (exercises[exIdx].sets ?? []).findIndex((s) => s.uid === uid)
    if (setIdx >= 0) return { exIdx, setIdx }
  }
  return null
}

// Ticks one open set: the one way a set becomes done, for a press in the app and for one outside it.
// Every running stopwatch stops and writes its time, so a stale one cannot leave rest switched off.
export function tickSet(session: types.ActiveSession, exIdx: number, setIdx: number, now: number, logId: string): types.ActiveSession {
  const exercises = session.exercises.map((ex, i) => ({
    ...ex,
    sets: ex.sets.map((s, j) => {
      const target = i === exIdx && j === setIdx
      let next = s
      if (target) {
        const { log_id: _old, done_at: _was, ...plain } = s
        next = { ...plain, log_id: logId, done_at: now }
      }
      if (next.timer_started_at != null) {
        const { timer_started_at, ...rest } = next
        return { ...rest, duration: elapsedSeconds(timer_started_at, next.duration, now), ...(target && { completed: true }) }
      }
      return target ? { ...next, completed: true } : next
    }),
  }))
  const logged = [...(Array.isArray(session.logged) ? session.logged : []).filter((id) => id !== logId), logId]
  const { front_uid: _was, ...rest } = session
  return { ...rest, exercises, logged }
}

// Takes one tick back, found by its log id wherever the set now is. Null when no done set carries it.
export function untickSet(session: types.ActiveSession, logId: string): { session: types.ActiveSession; uid: string | undefined } | null {
  let uid: string | undefined
  let found = false
  const exercises = session.exercises.map((ex) => {
    if (!ex.sets.some((s) => s.completed && s.log_id === logId)) return ex
    return {
      ...ex,
      sets: ex.sets.map((s) => {
        if (!s.completed || s.log_id !== logId) return s
        found = true
        uid = s.uid
        const { log_id: _old, done_at: _at, ...plain } = s
        return { ...plain, completed: false }
      }),
    }
  })
  if (!found) return null
  return { session: { ...session, exercises, logged: (Array.isArray(session.logged) ? session.logged : []).filter((id) => id !== logId) }, uid }
}

export interface RestPrefs { rest_enabled?: boolean; rest_seconds_default?: number }

// The rest that follows a set just ticked, in seconds; 0 for none. `exercises` is the workout with
// that set already done. None after the very last set, none until the superset round is complete;
// the length is the round's source member's own, else the default, else 90 s. An unset
// rest_enabled is on.
export function restAfterSet(exercises: types.ActiveSessionExercise[], exIdx: number, setIdx: number, prefs: RestPrefs): number {
  if (!exercises[exIdx]) return 0
  if (nextOpenExercise(exercises) < 0) return 0
  if (prefs.rest_enabled === false) return 0
  const round = roundRest(exercises, exIdx, setIdx)
  if (!round.rest) return 0
  const seconds = exercises[round.sourceExIdx]?.rest_seconds ?? prefs.rest_seconds_default ?? 90
  return seconds > 0 ? seconds : 0
}

export function applyRemoteActions(
  state: RemoteState,
  actions: readonly RemoteAction[],
  deps: { restAfter: (session: types.ActiveSession, setUid: string) => number },
): { state: RemoteState; outcomes: { id: string; outcome: RemoteOutcome }[]; ackedSeq: number } {
  let { session, rest } = state
  const outcomes: { id: string; outcome: RemoteOutcome }[] = []
  // Never less than what the session has already taken in: a snapshot drawn from this state holds all of that.
  let ackedSeq = session?.remote_seq ?? 0
  // Identity decides, not the order of arrival: a log read twice or out of order gives the same result.
  const inOrder = [...actions].sort((a, b) => a.seq - b.seq)
  for (const action of inOrder) {
    ackedSeq = Math.max(ackedSeq, action.seq)
    // Not this workout's: nothing of it is kept, not even its id.
    if (!session || action.session_id !== session.client_id) {
      outcomes.push({ id: action.id, outcome: 'other_session' })
      continue
    }
    const applied: string[] = session.applied_actions ?? []
    if (applied.includes(action.id)) {
      outcomes.push({ id: action.id, outcome: 'duplicate' })
      continue
    }
    let outcome: RemoteOutcome = 'applied'
    if (action.kind === 'set_done') {
      const at = findSetByUid(session.exercises, action.set_uid)
      if (!at) outcome = 'target_gone'
      else if (session.exercises[at.exIdx].sets[at.setIdx].completed) outcome = 'target_done'
      else {
        session = tickSet(session, at.exIdx, at.setIdx, action.at, action.id)
        // Ticking ends the rest that was on: the next set is being done.
        rest = null
        const seconds = nextOpenExercise(session.exercises) < 0 ? 0 : deps.restAfter(session, action.set_uid)
        if (seconds > 0) rest = { rest_id: restIdAfter(action.id), ends_at: action.at + seconds * 1000, duration_sec: seconds, after_set_uid: action.set_uid }
      }
    } else if (action.kind === 'undo') {
      // Only the latest tick can be taken back, as on the screen that offered it: after another
      // tick the press is void, on both sides.
      const latest = session.logged?.[session.logged.length - 1]
      const back = latest === action.log_id ? untickSet(session, action.log_id) : null
      if (!back) outcome = 'target_gone'
      else {
        session = { ...back.session, ...(back.uid && { front_uid: back.uid }) }
        // The rest that tick started goes with it; one that follows another set stays.
        if (rest && rest.after_set_uid === back.uid) rest = null
      }
    } else {
      const pressed = restAfterPress(rest, action, latestTickUid(session))
      if (pressed.applied) rest = pressed.rest
      else outcome = 'rest_gone'
    }
    session = { ...session, applied_actions: [...applied, action.id], remote_seq: Math.max(session.remote_seq ?? 0, action.seq) }
    outcomes.push({ id: action.id, outcome })
  }
  return { state: { session, rest }, outcomes, ackedSeq }
}

// The set of the latest tick, as "undo" would take it back: none while a set an undo put back
// stands in front. projectSnapshot's `last_done` names the same set.
export function latestTickUid(session: types.ActiveSession): string | undefined {
  const front = findSetByUid(session.exercises, session.front_uid)
  if (front && !session.exercises[front.exIdx].sets[front.setIdx].completed) return undefined
  const lastId = session.logged?.[session.logged.length - 1]
  if (!lastId) return undefined
  for (const ex of session.exercises) {
    const set = (ex.sets ?? []).find((s) => s.completed && s.log_id === lastId)
    if (set) return set.uid
  }
  return undefined
}

// What "more rest" and "skip" do to the rest, the one rule for the reducer here and for the
// snapshot native patches (SnapshotPatch.swift is the same). The buttons stay on the card after
// the rest has run out, until something redraws it, so they mean something on both sides of the
// end: "skip" ends the rest, "more rest" after the end starts one of that length from the press.
// A press for another rest than the one that is on changes nothing. With no rest on (the app drops
// one that ran out), "more rest" counts only after the set of the latest tick, and from the rest
// the press wrote down: pressed while that rest still ran, it gives the end the card showed.
export function restAfterPress(
  rest: RunningRest | null,
  action: Extract<RemoteAction, { kind: 'rest_add' | 'rest_skip' }>,
  latestUid: string | undefined,
): { rest: RunningRest | null; applied: boolean } {
  if (rest && rest.rest_id !== action.rest_id) return { rest, applied: false }
  if (action.kind === 'rest_skip') return { rest: null, applied: rest != null }
  const follows = rest ? rest.after_set_uid : action.set_uid != null && action.set_uid === latestUid ? action.set_uid : undefined
  if (!follows) return { rest, applied: false }
  const was: RunningRest | null = rest ?? (action.rest_ends_at != null && action.rest_duration_sec != null
    ? { rest_id: action.rest_id, ends_at: action.rest_ends_at, duration_sec: action.rest_duration_sec, after_set_uid: follows }
    : null)
  if (was && !(was.ends_at != null && was.ends_at <= action.at)) return { rest: adjustedRest(was, action.delta_sec, action.at), applied: true }
  if (!(action.delta_sec > 0)) return { rest, applied: false }
  return { rest: { rest_id: action.rest_id, ends_at: action.at + action.delta_sec * 1000, duration_sec: action.delta_sec, after_set_uid: follows }, applied: true }
}

// More or less rest, as the app's own buttons give it: the end never moves before `now`, and a
// paused rest taken down to nothing is over.
export function adjustedRest(rest: RunningRest, deltaSec: number, now: number): RunningRest {
  const duration_sec = Math.max(1, rest.duration_sec + deltaSec)
  if (rest.paused_remaining_ms != null) {
    const left = rest.paused_remaining_ms + deltaSec * 1000
    const { paused_remaining_ms: _was, ...running } = rest
    return left <= 0 ? { ...running, ends_at: now, duration_sec } : { ...rest, paused_remaining_ms: left, duration_sec }
  }
  if (rest.ends_at == null) return rest
  return { ...rest, ends_at: Math.max(now, rest.ends_at + deltaSec * 1000), duration_sec }
}
