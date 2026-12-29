import type * as types from '../types'
import type { Translate } from '../i18n'
import { isSetSaved, sessionSetEffort } from '../stores/workoutSession'
import { savesUnseenFigure } from './lastSets'
import { distanceUnitFromSettings, distanceUnitLabel, metersToDisplay } from './distance'
import { formatDuration } from './duration'
import { formatNumber } from './number'
import {
  findSetByUid, restAfterPress, restAfterSet, restIdAfter,
  type RemoteAction, type RemoteState, type RestPrefs, type RunningRest,
} from './remoteActions'
import { groupOf, nextSupersetTarget } from './supersets'
import { formatSet, trackingTypeOf } from './trackingType'
import { displayWeight } from './weight'
import { nextOpenExercise, nextOpenSet, setOrdinals } from './workoutSets'

// What native draws, and the rule it follows for a press. Only the phone needs this, so it is not
// in the package's index (the web export would carry it for nothing): import it from
// '@lyftr/shared/src/activity'. docs/guides/live-activity.md.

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
  /** How the card draws this set. Only words and names for the eye: no rule reads it. */
  face?: SnapshotFace
}

/** The parts of a card, finished: docs/guides/live-activity.md has the design they serve. */
export interface SnapshotFace {
  /** The largest thing while lifting: the weight, else the reps, else the time to hold. */
  big: string
  /** After it: "kg", "reps", "hold". */
  unit: string
  /** Under the unit: "× 5". Empty when the unit says it all. */
  small: string
  /** The few characters of the island: "100×5". */
  short: string
  /** Under the name: "Set 3 of 4", "Last set · 4 of 4". */
  under: string
  /** Beside the bar: "Then: Leg Press". May be empty. */
  side: string
  /** Beside the bar while the rest before this set runs: "Next: 100 kg × 5". */
  next: string
  /** The button: "Set 3 done". */
  done: string
  /** The exercise's bar, one letter a set: b, p (warm-up), u (second of a superset) for done ones, > for this set, o to come. */
  marks: string
  /** Which drawing stands beside the name; '' for none. A name, so pictures can be added without a change here. */
  picture: string
  /** The exercise's own figure, by name ("barbell-squat"); the card draws it where it holds the file, else the gear. Empty for none. */
  figure?: string
  /** The whole of it for VoiceOver. */
  speech: string
}

export interface SnapshotLabels {
  undo: string
  done: string
  add_rest: string
  skip_rest: string
  rest: string
  rest_over: string
  paused: string
  next: string
  open_to_continue: string
  all_done: string
  /** "Rest · of {t}": native puts the length in, as m:ss. */
  rest_until?: string
  /** "Open Lyftr", the link on the card when every set is done. */
  open_app?: string
  /** VoiceOver: "Rest until {t}" is not possible without a clock format, so: "Rest". */
  finish_in_app?: string
  sets_unit?: string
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
  /** The latest tick, and its set as it would stand in front again: what "undo" takes back. */
  last_done: { log_id: string; target: SnapshotTarget } | null
  rest: RunningRest | null
  /** Seconds a press on "more rest" adds. */
  rest_step_sec: number
  labels: SnapshotLabels
  /** Epoch ms after which nothing has happened for too long to show the card as current. */
  stale_at?: number
  /** What the card says then: "No set since 14:05". True for as long as it stands. */
  stale_label?: string
  /** Epoch ms that sentence speaks of; the card writes it as a time of day where the label says "{t}". */
  stale_since?: number
  /** Sets done so far, as text. */
  sets_done?: string
  /** The unit the weights on the card are written in. Absent while no unit is known. */
  weight_unit?: string
  /** What the phone does at the end of a rest with the app away: 'vibrate', 'sound' or 'off'.
   *  Absent while the app has not read the person's choice: native then keeps the one it has. */
  rest_alert?: string
}

// The unit a card is written in. The account's own once it is known; until then the one the card
// last shown was written in, so a start that has not read the settings yet (a press on the lock
// screen woke the app) never rewrites a card of kilograms in the default unit, or with none.
export const unitToShow = (known: boolean, own: string, kept: string): string => (known ? own : kept)

export interface SnapshotFormat {
  title: (ex: types.ActiveSessionExercise) => string
  detail: (ex: types.ActiveSessionExercise, set: types.ActiveSessionSet) => string
  position: (ex: types.ActiveSessionExercise, setIdx: number) => string
  positionShort: (ex: types.ActiveSessionExercise, setIdx: number) => string
  face?: (exercises: types.ActiveSessionExercise[], exIdx: number, setIdx: number, set: types.ActiveSessionSet) => SnapshotFace
  staleLabel?: () => string
  canLog: (session: types.ActiveSession, ex: types.ActiveSessionExercise, set: types.ActiveSessionSet) => boolean
  /** As restAfterSet: `exercises` has the set already done. */
  restAfter: (exercises: types.ActiveSessionExercise[], exIdx: number, setIdx: number) => number
  labels: SnapshotLabels
  restStepSec: number
  /** The unit the weights are written in, '' for none. */
  unit?: string
  /** The person's choice for the end of a rest; leave out while it has not been read. */
  restAlert?: string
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
  const describe = (exercises: types.ActiveSessionExercise[], here: At, open: types.ActiveSessionSet): SnapshotTarget => {
    const ex = exercises[here.exIdx]
    const done = exercises.map((r, i) => (i !== here.exIdx ? r : { ...r, sets: r.sets.map((s, j) => (j === here.setIdx ? { ...s, completed: true } : s)) }))
    return {
      set_uid: open.uid ?? '',
      title: format.title(ex),
      detail: format.detail(ex, open),
      position: format.position(ex, here.setIdx),
      position_short: format.positionShort(ex, here.setIdx),
      rest_after_sec: Math.round(format.restAfter(done, here.exIdx, here.setIdx)),
      // Judged as the set stands now; JavaScript draws again whenever anything about it changes.
      can_log: !!open.uid && format.canLog(session, ex, open),
      ...(format.face && { face: format.face(exercises, here.exIdx, here.setIdx, open) }),
    }
  }
  // The latest tick, if its set is still there and still done.
  const lastId = session.logged?.[session.logged.length - 1]
  let last_done: ActivitySnapshot['last_done'] = null
  let lastAt: At | null = null
  if (lastId) {
    for (let i = 0; i < rows.length && !last_done; i++) {
      const j = rows[i].sets.findIndex((s) => s.completed && s.log_id === lastId)
      if (j < 0) continue
      const open = { ...rows[i].sets[j], completed: false }
      const before = rows.map((r, k) => (k !== i ? r : { ...r, sets: r.sets.map((s, n) => (n === j ? open : s)) }))
      lastAt = { exIdx: i, setIdx: j }
      last_done = { log_id: lastId, target: describe(before, lastAt, open) }
    }
  }
  // A set an undo put back in front stays there. Else the next set is the one after the set the rest
  // follows, or after the latest tick; with neither, the first open one. Native keeps the order it
  // was given through a tick and an undo, so the order here must not depend on a rest being on.
  const found = findSetByUid(rows, session.front_uid)
  const front = found && !rows[found.exIdx].sets[found.setIdx].completed ? found : null
  // One step back, not two: with an undone set in front, the tick before it is not offered.
  if (front) last_done = null
  let at = front
    ? front
    : nextTarget(rows, (rest && findSetByUid(rows, rest.after_set_uid)) ?? lastAt)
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
    const here = at
    targets.push(describe(rows, here, rows[here.exIdx].sets[here.setIdx]))
    const done = rows.map((r, i) => (i !== here.exIdx ? r : { ...r, sets: r.sets.map((x, j) => (j === here.setIdx ? { ...x, completed: true } : x)) }))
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
    last_done,
    // Native reads whole numbers.
    rest: rest && {
      ...rest,
      ends_at: rest.ends_at == null ? null : Math.round(rest.ends_at),
      duration_sec: Math.round(rest.duration_sec),
      ...(rest.paused_remaining_ms != null && { paused_remaining_ms: Math.round(rest.paused_remaining_ms) }),
    },
    rest_step_sec: format.restStepSec,
    labels: format.labels,
    ...(format.staleLabel && staleness(session, rest, format.staleLabel)),
    ...(format.unit && { weight_unit: format.unit }),
    ...(format.restAlert && { rest_alert: format.restAlert }),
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

/** How long after the last thing that happened the card stops claiming to be now. */
export const STALE_AFTER_MS = 30 * 60 * 1000

// When the card goes stale, and the sentence it shows then. Counted from the last set done (or
// the start), so a workout left open says since when, in words that stay true for hours.
function staleness(session: types.ActiveSession, rest: RunningRest | null, label: () => string) {
  const done = session.exercises.flatMap((ex) => ex.sets).filter((s) => s.completed)
  const since = Math.max(new Date(session.started_at).getTime(), ...done.map((s) => s.done_at ?? 0))
  const from = Math.max(since, rest?.ends_at ?? 0)
  return { stale_at: Math.round(from + STALE_AFTER_MS), stale_label: label(), stale_since: Math.round(since), sets_done: formatNumber(done.length, { decimals: 0 }) }
}

const PICTURES: Record<string, string> = {
  barbell: 'barbell', dumbbell: 'dumbbell', kettlebell: 'kettlebell', kettlebells: 'kettlebell', cable: 'cable',
  bands: 'bands', band: 'bands', 'body only': 'bodyweight', bodyweight: 'bodyweight', 'e-z curl bar': 'ez-bar',
  'ez bar': 'ez-bar', 'exercise ball': 'exercise-ball', 'medicine ball': 'medicine-ball',
}

/** The drawing for an exercise: its gear, by name. '' where none fits, and then nothing is drawn. */
// The name the card looks a figure up by: the catalogue name in small letters and digits, the
// rest as single hyphens ("3/4 Sit-Up" is "3-4-sit-up"). An exercise of the person's own has
// none: its name is theirs, and their "Squat" may be another lift. A build that holds figures
// under other names passes its own lookup to snapshotFormat.
export function figureNameOf(exercise: types.Exercise | undefined): string {
  if (!exercise || exercise.is_custom) return ''
  return (exercise.catalog_name ?? exercise.name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

export function pictureOf(exercise: types.Exercise | undefined): string {
  return PICTURES[String(exercise?.equipment ?? '').toLowerCase()] ?? ''
}

/** Seconds one press on "more rest" outside the app adds. */
export const REMOTE_REST_STEP_SEC = 15

// A time to hold, where there is room for a few letters only and a clock form would read as a
// countdown: "45 s", from a minute on "1m30".
function holdShort(seconds: number, t: Translate): string {
  const s = Math.max(0, Math.round(seconds))
  if (s < 60) return t('workouts.activity.holdSeconds', { n: formatNumber(s, { decimals: 0 }) }) as string
  return t('workouts.activity.holdMinutes', { m: formatNumber(Math.floor(s / 60), { decimals: 0 }), s: String(s % 60).padStart(2, '0') }) as string
}

// The app's own formatting for a snapshot. `unit` is the unit to show ('' while unknown).
export function snapshotFormat(opts: {
  t: Translate; unit: string; unitKnown: boolean; prefs: RestPrefs & { distance_unit?: string | null; weight_unit?: string | null }
  /** The figure's name for an exercise, '' for none. Default: figureNameOf. */
  figure?: (exercise: types.Exercise | undefined) => string
  /** What the phone does at the end of a rest; leave out while the choice has not been read. */
  restAlert?: string
}): SnapshotFormat {
  const { t, unit } = opts
  const distanceUnit = opts.unitKnown ? distanceUnitFromSettings(opts.prefs) : ''
  const figure = opts.figure ?? figureNameOf
  return {
    title: (ex) => ex.exercise?.name ?? '',
    // What a tick would save: what was typed, else the target.
    detail: (ex, set) => formatSet({
      reps: set.actual_reps || set.target_reps,
      weight: set.actual_weight || set.target_weight,
      ...sessionSetEffort(set, trackingTypeOf(ex.exercise)),
    }, { unit, distanceUnit, t }),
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
    face: (exercises, exIdx, setIdx, set) => {
      const ex = exercises[exIdx]
      const type = trackingTypeOf(ex.exercise)
      const reps = set.actual_reps || set.target_reps || 0
      const weight = set.actual_weight || set.target_weight || 0
      const { duration = 0, distance = 0 } = sessionSetEffort(set, type)
      const load = weight > 0 ? formatNumber(displayWeight(weight, unit)) : ''
      const detail = formatSet({ reps, weight, duration, distance }, { unit, distanceUnit, t })
      // The number, by the fields the set holds, as formatSet reads them.
      let parts = { big: '—', unit: '', small: '', short: '—' }
      if (distance > 0) {
        const d = formatNumber(metersToDisplay(distance, distanceUnit), { decimals: 2 })
        parts = { big: d, unit: distanceUnitLabel(distanceUnit), small: duration > 0 ? formatDuration(duration) : '', short: d }
      } else if (duration > 0) {
        parts = load
          ? { big: load, unit, small: formatDuration(duration), short: load }
          : { big: formatDuration(duration), unit: t('workouts.activity.hold') as string, small: '', short: holdShort(duration, t) }
      } else if (reps >= 1) {
        parts = load
          ? { big: load, unit, small: `× ${formatNumber(reps, { decimals: 0 })}`, short: `${load}×${formatNumber(reps, { decimals: 0 })}` }
          : { big: formatNumber(reps, { decimals: 0 }), unit: t('workouts.activity.reps') as string, small: '', short: t('common.count.reps', { count: reps }) as string }
      }
      const ordinals = setOrdinals(ex.sets)
      const mine = ordinals[setIdx]
      const total = ordinals.filter((o) => o.warmup === mine.warmup).length
      const numbers = { n: formatNumber(mine.ordinal, { decimals: 0 }), total: formatNumber(total, { decimals: 0 }) }
      const position = (mine.warmup ? t('workouts.activity.warmupOf', numbers) : t('workouts.activity.setOf', numbers)) as string
      const last = !mine.warmup && mine.ordinal === total && total > 1
      // What comes when this exercise is through: the next one with a set to do.
      const after = last ? exercises.find((other, i) => i !== exIdx && other.sets.some((s) => !s.completed)) : undefined
      const group = groupOf(exercises, exIdx)
      const second = !!group && exIdx > group.start
      const marks = ex.sets.slice(0, 16).map((s, j) => (j === setIdx ? '>' : !s.completed ? 'o' : s.is_warmup ? 'p' : second ? 'u' : 'b')).join('')
      const name = ex.exercise?.name ?? ''
      // In a superset the place in it comes first, as the app's own list writes it: "B2".
      const tag = group ? `${group.letter}${formatNumber(exIdx - group.start + 1, { decimals: 0 })} · ` : ''
      return {
        ...parts,
        under: tag + (last ? (t('workouts.activity.lastSet', numbers) as string) : position),
        side: after?.exercise?.name ? (t('workouts.activity.then', { name: after.exercise.name }) as string) : '',
        next: t('workouts.activity.nextLine', { what: detail }) as string,
        done: (mine.warmup ? t('workouts.activity.warmupDone', numbers) : t('workouts.activity.setDone', numbers)) as string,
        marks,
        picture: pictureOf(ex.exercise),
        figure: figure(ex.exercise),
        speech: `${name}, ${position}, ${detail}.`,
      }
    },
    // A clock time, not a count: it stays true while nobody looks. The card writes the time in
    // ("{t}"): only the phone knows whether its owner reads 14:05 or 2:05 PM.
    staleLabel: () => t('workouts.activity.noSetSince', { time: '{t}' }) as string,
    canLog: (session, ex, set) => canLogBlind(session, ex, set, opts.unitKnown),
    restAfter: (exercises, exIdx, setIdx) => restAfterSet(exercises, exIdx, setIdx, opts.prefs),
    labels: {
      undo: t('common.undo') as string,
      done: t('workouts.activity.done') as string,
      add_rest: t('workouts.activity.addRest', { seconds: formatNumber(REMOTE_REST_STEP_SEC, { decimals: 0 }) }) as string,
      skip_rest: t('workouts.rest.skip') as string,
      rest: t('workouts.activity.rest') as string,
      rest_over: t('workouts.rest.label.over') as string,
      paused: t('workouts.rest.label.paused') as string,
      next: t('workouts.activity.next') as string,
      open_to_continue: t('workouts.activity.openToContinue') as string,
      all_done: t('workouts.activity.allDone') as string,
      rest_until: t('workouts.activity.restUntil', { time: '{t}' }) as string,
      open_app: t('workouts.activity.openApp') as string,
      finish_in_app: t('workouts.activity.finishInApp') as string,
      sets_unit: t('workouts.activity.sets') as string,
    },
    restStepSec: REMOTE_REST_STEP_SEC,
    unit,
    ...(opts.restAlert && { restAlert: opts.restAlert }),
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
      last_done: { log_id: action.id, target: done },
      rest: done.rest_after_sec > 0
        ? { rest_id: restIdAfter(action.id), ends_at: action.at + done.rest_after_sec * 1000, duration_sec: done.rest_after_sec, after_set_uid: done.set_uid }
        : null,
    }
  }
  if (action.kind === 'undo') {
    const last = snapshot.last_done
    if (!last || last.log_id !== action.log_id) return next
    const behind = snapshot.current ? [snapshot.current, ...snapshot.upcoming] : snapshot.upcoming
    return {
      ...next,
      current: last.target,
      upcoming: behind.slice(0, SNAPSHOT_UPCOMING),
      open_beyond: snapshot.open_beyond + Math.max(0, behind.length - SNAPSHOT_UPCOMING),
      last_done: null,
      rest: snapshot.rest && snapshot.rest.after_set_uid === last.target.set_uid ? null : snapshot.rest,
    }
  }
  return { ...next, rest: restAfterPress(snapshot.rest, action, snapshot.last_done?.target.set_uid).rest }
}
