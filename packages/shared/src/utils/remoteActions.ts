import type * as types from '../types'
import type { Translate } from '../i18n'
import { elapsedSeconds, isSetSaved, sessionSetEffort } from '../stores/workoutSession'
import { savesUnseenFigure } from './lastSets'
import { formatNumber } from './number'
import { groupOf, nextSupersetTarget, roundRest } from './supersets'
import { formatSet, trackingTypeOf } from './trackingType'
import { uuidV4 } from './uuid'
import { nextOpenExercise, nextOpenSet, setOrdinals } from './workoutSets'

// A button outside the app (the lock screen, the Dynamic Island) may be pressed while the app's
// JavaScript is not running. So native code never changes the workout: it writes the press down as
// an action and redraws from a small snapshot. Everything here is the JavaScript half: the one
// reducer that takes actions in, each at most once, and the builder of the snapshot native draws.
// docs/guides/live-activity.md has the whole protocol.

export type RemoteAction =
  | { id: string; seq: number; kind: 'set_done'; session_id: string; set_uid: string; base_rev: number; at: number }
  | { id: string; seq: number; kind: 'rest_add'; session_id: string; rest_id: string; delta_sec: number; base_rev: number; at: number }
  | { id: string; seq: number; kind: 'rest_skip'; session_id: string; rest_id: string; base_rev: number; at: number }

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
  return { ...session, exercises, logged }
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
    } else if (!rest || rest.rest_id !== action.rest_id || (rest.ends_at != null && rest.ends_at <= action.at)) {
      outcome = 'rest_gone'
    } else if (action.kind === 'rest_skip') {
      rest = null
    } else {
      rest = adjustedRest(rest, action.delta_sec, action.at)
    }
    session = { ...session, applied_actions: [...applied, action.id], remote_seq: Math.max(session.remote_seq ?? 0, action.seq) }
    outcomes.push({ id: action.id, outcome })
  }
  return { state: { session, rest }, outcomes, ackedSeq }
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

// ---- What native draws -------------------------------------------------------------------

/** One set as native shows it. Every string is already in the person's language, unit and notation: native formats nothing. */
export interface SnapshotTarget {
  set_uid: string
  title: string
  detail: string
  position: string
  /** The same in a few characters, for the Dynamic Island: "2/4". */
  position_short: string
  /** The rest a tick of this set starts, in seconds; 0 for none. */
  rest_after_sec: number
  /** Whether a blind "done" from outside the app would be a set the finished workout keeps. */
  can_log: boolean
}

export interface SnapshotLabels {
  done: string
  add_rest: string
  skip_rest: string
  rest: string
  rest_over: string
  paused: string
  next: string
  open_to_continue: string
  all_done: string
}

export interface ActivitySnapshot {
  schema: 1
  session_id: string
  rev: number
  finished: boolean
  /** Epoch ms. */
  started_at: number
  name: string
  current: SnapshotTarget | null
  upcoming: SnapshotTarget[]
  /** Sets still to do after the ones listed: with none in front, whether the app has to be opened to go on. */
  open_beyond: number
  rest: RunningRest | null
  /** Seconds a press on "more rest" adds. */
  rest_step_sec: number
  labels: SnapshotLabels
}

export interface SnapshotFormat {
  title: (ex: types.ActiveSessionExercise) => string
  detail: (ex: types.ActiveSessionExercise, set: types.ActiveSessionSet) => string
  position: (ex: types.ActiveSessionExercise, setIdx: number) => string
  positionShort: (ex: types.ActiveSessionExercise, setIdx: number) => string
  canLog: (session: types.ActiveSession, ex: types.ActiveSessionExercise, set: types.ActiveSessionSet) => boolean
  /** As restAfterSet: `exercises` has the set already done. */
  restAfter: (exercises: types.ActiveSessionExercise[], exIdx: number, setIdx: number) => number
  labels: SnapshotLabels
  restStepSec: number
}

/** How many sets ahead the lock screen can go by itself. With `current` that is nine, well inside ActivityKit's 4 KB. */
export const SNAPSHOT_UPCOMING = 8

type At = { exIdx: number; setIdx: number }

const firstOfExercise = (rows: types.ActiveSessionExercise[], exIdx: number): At | null => {
  if (exIdx < 0) return null
  if (groupOf(rows, exIdx)) {
    const to = nextSupersetTarget(rows, exIdx, -1)
    if (to) return to
  }
  const setIdx = nextOpenSet(rows[exIdx].sets)
  return setIdx >= 0 ? { exIdx, setIdx } : null
}

// The set to do next. After a set: the rest of its round or exercise, then the next exercise with
// something to do. With nothing before it: the first open exercise.
export function nextTarget(rows: types.ActiveSessionExercise[], after?: At | null): At | null {
  if (!after || !rows[after.exIdx]) return firstOfExercise(rows, nextOpenExercise(rows))
  const group = groupOf(rows, after.exIdx)
  if (group) {
    const inRound = nextSupersetTarget(rows, after.exIdx, after.setIdx)
    if (inRound) return inRound
  } else {
    const setIdx = nextOpenSet(rows[after.exIdx].sets)
    if (setIdx >= 0) return { exIdx: after.exIdx, setIdx }
  }
  return firstOfExercise(rows, nextOpenExercise(rows, group?.end ?? after.exIdx))
}

export function projectSnapshot(state: RemoteState, rev: number, format: SnapshotFormat): ActivitySnapshot | null {
  const { session, rest } = state
  if (!session?.client_id) return null
  let rows = session.exercises
  const targets: SnapshotTarget[] = []
  // While resting, the next set is the one after the set the rest follows.
  let at = nextTarget(rows, rest ? findSetByUid(rows, rest.after_set_uid) : null)
  let beyond = 0
  while (at) {
    // Past what native is given, the sets are only counted.
    if (targets.length > SNAPSHOT_UPCOMING) {
      const here = at
      beyond += 1
      rows = rows.map((r, i) => (i !== here.exIdx ? r : { ...r, sets: r.sets.map((s, j) => (j === here.setIdx ? { ...s, completed: true } : s)) }))
      at = beyond < 500 ? nextTarget(rows, at) : null
      continue
    }
    const ex = rows[at.exIdx]
    const set = ex.sets[at.setIdx]
    const here = at
    const done = rows.map((r, i) => (i !== here.exIdx ? r : { ...r, sets: r.sets.map((s, j) => (j === here.setIdx ? { ...s, completed: true } : s)) }))
    targets.push({
      set_uid: set.uid ?? '',
      title: format.title(ex),
      detail: format.detail(ex, set),
      position: format.position(ex, at.setIdx),
      position_short: format.positionShort(ex, at.setIdx),
      rest_after_sec: Math.round(format.restAfter(done, at.exIdx, at.setIdx)),
      // Judged as the set stands now; JavaScript draws again whenever anything about it changes.
      can_log: !!set.uid && format.canLog(session, ex, set),
    })
    rows = done
    at = nextTarget(rows, at)
  }
  return {
    schema: 1,
    session_id: session.client_id,
    rev,
    finished: false,
    started_at: new Date(session.started_at).getTime(),
    name: session.name,
    current: targets[0] ?? null,
    upcoming: targets.slice(1),
    open_beyond: beyond,
    // Native reads whole numbers.
    rest: rest && {
      ...rest,
      ends_at: rest.ends_at == null ? null : Math.round(rest.ends_at),
      duration_sec: Math.round(rest.duration_sec),
      ...(rest.paused_remaining_ms != null && { paused_remaining_ms: Math.round(rest.paused_remaining_ms) }),
    },
    rest_step_sec: format.restStepSec,
    labels: format.labels,
  }
}

// Whether a "done" pressed without looking at the app would be kept when the workout is finished:
// not while a stopwatch runs (the person is mid-set), not while the unit question is open for this
// set, and a set of time or distance only when it says how much.
export function canLogBlind(session: types.ActiveSession, ex: types.ActiveSessionExercise, set: types.ActiveSessionSet, unitIsKnown: boolean): boolean {
  if (set.completed) return false
  if (session.exercises.some((row) => row.sets.some((s) => s.timer_started_at != null))) return false
  if (!unitIsKnown && savesUnseenFigure(set)) return false
  return isSetSaved({ ...set, completed: true }, trackingTypeOf(ex.exercise))
}

/** Seconds one press on "more rest" outside the app adds. */
export const REMOTE_REST_STEP_SEC = 30

// The app's own formatting for a snapshot. `unit` is the unit to show ('' while unknown).
export function snapshotFormat(opts: { t: Translate; unit: string; unitKnown: boolean; prefs: RestPrefs }): SnapshotFormat {
  const { t, unit } = opts
  return {
    title: (ex) => ex.exercise?.name ?? '',
    // What a tick would save: what was typed, else the target.
    detail: (ex, set) => formatSet({
      reps: set.actual_reps || set.target_reps,
      weight: set.actual_weight || set.target_weight,
      ...sessionSetEffort(set, trackingTypeOf(ex.exercise)),
    }, { unit, t }),
    position: (ex, setIdx) => {
      const ordinals = setOrdinals(ex.sets)
      const mine = ordinals[setIdx]
      const total = ordinals.filter((o) => o.warmup === mine.warmup).length
      const numbers = { n: formatNumber(mine.ordinal, { decimals: 0 }), total: formatNumber(total, { decimals: 0 }) }
      return (mine.warmup ? t('workouts.activity.warmupOf', numbers) : t('workouts.activity.setOf', numbers)) as string
    },
    positionShort: (ex, setIdx) => {
      const ordinals = setOrdinals(ex.sets)
      const mine = ordinals[setIdx]
      const total = ordinals.filter((o) => o.warmup === mine.warmup).length
      return `${formatNumber(mine.ordinal, { decimals: 0 })}/${formatNumber(total, { decimals: 0 })}`
    },
    canLog: (session, ex, set) => canLogBlind(session, ex, set, opts.unitKnown),
    restAfter: (exercises, exIdx, setIdx) => restAfterSet(exercises, exIdx, setIdx, opts.prefs),
    labels: {
      done: t('workouts.activity.done') as string,
      add_rest: t('workouts.activity.addRest', { seconds: formatNumber(REMOTE_REST_STEP_SEC, { decimals: 0 }) }) as string,
      skip_rest: t('workouts.rest.skip') as string,
      rest: t('workouts.activity.rest') as string,
      rest_over: t('workouts.rest.label.over') as string,
      paused: t('workouts.rest.label.paused') as string,
      next: t('workouts.activity.next') as string,
      open_to_continue: t('workouts.activity.openToContinue') as string,
      all_done: t('workouts.activity.allDone') as string,
    },
    restStepSec: REMOTE_REST_STEP_SEC,
  }
}

// ---- The native patch, mirrored ----------------------------------------------------------

/** The snapshot as native keeps it: what JavaScript published, plus native's own counters. */
export interface NativeSnapshot extends ActivitySnapshot {
  /** Goes up with every redraw; a button carries the value it was drawn with. */
  seq: number
}

// What native does to its snapshot when a button is pressed, before JavaScript has seen the action.
// The Swift in apps/app/modules/workout-activity/ios/SnapshotPatch.swift is the same rule; the
// cases in remoteActions.fixtures.json are run through both.
export function patchSnapshot(snapshot: NativeSnapshot, action: RemoteAction): NativeSnapshot {
  const next = { ...snapshot, seq: snapshot.seq + 1 }
  if (action.kind === 'set_done') {
    const done = snapshot.current
    if (!done || done.set_uid !== action.set_uid) return next
    const [current = null, ...upcoming] = snapshot.upcoming
    return {
      ...next, current, upcoming,
      rest: done.rest_after_sec > 0
        ? { rest_id: restIdAfter(action.id), ends_at: action.at + done.rest_after_sec * 1000, duration_sec: done.rest_after_sec, after_set_uid: done.set_uid }
        : null,
    }
  }
  const rest = snapshot.rest
  if (!rest || rest.rest_id !== action.rest_id || (rest.ends_at != null && rest.ends_at <= action.at)) return next
  return { ...next, rest: action.kind === 'rest_skip' ? null : adjustedRest(rest, action.delta_sec, action.at) }
}
