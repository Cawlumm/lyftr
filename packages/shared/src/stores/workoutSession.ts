import { create } from 'zustand'
import * as types from '../types'
import { StorageAdapter } from '../storage'
import { moveItem, remapIndex } from '../utils/reorder'
import { linkWithNext, normaliseSupersets, unlinkFromNext } from '../utils/supersets'
import { isSetLogged, setInputs, trackingTypeOf, type TrackingType } from '../utils/trackingType'
import { MAX_DURATION_SECONDS } from '../utils/duration'
import { nextOpenExercise, normaliseRpe } from '../utils/workoutSets'
import { uuidV4 } from '../utils/uuid'
import { addedSet, type LastTimes } from '../utils/lastSets'
import { swapInSession } from '../utils/swapExercise'
import { utcOffsetMinutes } from '../utils/dateUtils'
import { applyRemoteActions, ensureSetUids, findSetByUid, tickSet, type RemoteAction, type RemoteOutcome, type RunningRest } from '../utils/remoteActions'

// Same keys as the web app's localStorage — a future web migration to @lyftr/shared
// is a drop-in. Exported so tests (and hydration seeding) can reference them.
export const WORKOUT_SESSION_KEY = 'lyftr_active_session'
export const GYM_UI_KEY = 'lyftr_gym_ui'
// Sessions of accounts other than the one signed in: kept for their owner, never shown to anyone else.
export const PARKED_SESSIONS_KEY = 'lyftr_parked_sessions'
// The rest that is on, so that it is still on after the app was closed and opened again.
export const REST_KEY = 'lyftr_rest'

// A fresh, unlogged set: the one place that spells the fields out.
export const blankSessionSet = (setNumber: number): types.ActiveSessionSet => ({
  set_number: setNumber, target_reps: 0, target_weight: 0, actual_reps: 0, actual_weight: 0, completed: false,
})

// A set's time and distance as they are saved: what was logged, else the target, because a ticked
// set left empty means "did the target". Logging either one means the other was left out on purpose.
export function sessionSetEffort(s: types.ActiveSessionSet, type: TrackingType): { duration?: number; distance?: number } {
  const inputs = setInputs(type)
  const empty = !s.duration && !s.distance
  const duration = (empty && inputs.duration && s.target_duration) || s.duration
  const distance = (empty && inputs.distance && s.target_distance) || s.distance
  return { ...(duration != null && { duration }), ...(distance != null && { distance }) }
}

// Whether finishing saves this set: it is ticked, and a time or distance set says how much.
export const isSetSaved = (s: types.ActiveSessionSet, type: TrackingType): boolean =>
  s.completed && (setInputs(type).reps || isSetLogged(sessionSetEffort(s, type), type))

export type SetUpdateField = 'actual_reps' | 'actual_weight' | 'duration' | 'distance'

// A stopwatch resumes: the time already on the set is the base, so start, stop, start counts
// both runs and never discards the first.
export const elapsedSeconds = (startedAt: number, base = 0, now = Date.now()) =>
  Math.min(MAX_DURATION_SECONDS, Math.max(0, base) + Math.max(0, Math.round((now - startedAt) / 1000)))

// Weights closer than this are the same weight: half the finest step either unit shows.
const SAME_LBS = 0.05
const sameNumber = (a: number, b: number) => Math.abs(a - b) < SAME_LBS
// An empty weight stands for its target, so two empty sets are alike only if their targets are.
const sameLoad = (a: types.ActiveSessionSet, b: types.ActiveSessionSet) =>
  sameNumber(a.actual_weight, b.actual_weight) && (a.actual_weight > 0 || sameNumber(a.target_weight, b.target_weight))

const loggedIds = (session: types.ActiveSession): string[] => (Array.isArray(session.logged) ? session.logged : [])

function findLogged(exercises: types.ActiveSessionExercise[], logId: string): { exIdx: number; setIdx: number } | null {
  for (let exIdx = 0; exIdx < exercises.length; exIdx++) {
    const setIdx = exercises[exIdx].sets.findIndex((s) => s.completed && s.log_id === logId)
    if (setIdx >= 0) return { exIdx, setIdx }
  }
  return null
}

// The rest that was on when a set was ticked, kept in case that tick is taken back.
interface EndedRest { restingLogId: string; durationSec: number; endsAt: number | null; pausedMs: number | null }

export type GymPhase = 'exercise-info' | 'exercise'

type GymUiState = { phase: GymPhase; exIdx: number; setIdx: number }

// The longest a held grip's numbers go unwritten.
const HELD_SAVE_MS = 1000

const DEFAULT_GYM_UI: GymUiState = { phase: 'exercise', exIdx: 0, setIdx: 0 }

// Where the gym screen opens: the first exercise with a set still to do.
const openingAt = (session: types.ActiveSession | null): GymUiState => {
  const i = nextOpenExercise(session?.exercises ?? [])
  return i > 0 ? { ...DEFAULT_GYM_UI, exIdx: i } : DEFAULT_GYM_UI
}

// Persisted state is not trusted input. The old hydrate wrapped only JSON.parse, which
// catches `{{{not json` and nothing else -- so any VALID json of the wrong shape parsed
// clean and then killed the first consumer to reach into it. Measured against the live
// app: `"hello"`, `[1,2,3]`, `{"name":"X"}` and `{"name":"X","exercises":null}` each
// rendered a white screen on boot, still signed in, unrecoverable without devtools.
// A user cannot clear their own localStorage; a session written by an older build, or a
// half-finished write, is enough to reach this. Shape-check, and treat a value we cannot
// read as no session at all -- losing an unreadable session beats losing the app.
export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

// Only what the consumers actually walk: every screen maps exercises, then maps sets.
// Field-by-field validation would be a second copy of the type to keep in step.
export const isActiveSession = (val: unknown): val is types.ActiveSession =>
  isRecord(val)
  && typeof val.name === 'string'
  && Array.isArray(val.exercises)
  && val.exercises.every(ex => isRecord(ex) && Array.isArray(ex.sets))

const isSessionOwner = (v: unknown): v is types.SessionOwner =>
  isRecord(v) && typeof v.user_id === 'number' && Number.isFinite(v.user_id) && typeof v.server_url === 'string'

const sameOwner = (a?: types.SessionOwner | null, b?: types.SessionOwner | null) =>
  !!a && !!b && a.user_id === b.user_id && a.server_url === b.server_url

// A malformed owner makes the session unowned rather than unreadable: losing the claim beats losing the workout.
function readableSession(val: unknown): types.ActiveSession | null {
  if (!isActiveSession(val)) return null
  if ('owner' in val && !isSessionOwner(val.owner)) delete val.owner
  // A session saved before ids existed gets one now, so finishing it is as retry-safe as any other.
  if (typeof val.client_id !== 'string' || !val.client_id) val.client_id = uuidV4()
  // Likewise its sets: each gets the lasting id a button outside the app names it by.
  val.exercises = ensureSetUids(val.exercises)
  if ('applied_actions' in val && !Array.isArray(val.applied_actions)) delete val.applied_actions
  return val
}

// The rest as it is kept: by the set it follows, never by a position, and by the instant it ends.
function parseRest(raw: string | null): RunningRest | null {
  if (!raw) return null
  let val: unknown
  try {
    val = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(val)) return null
  const { rest_id, ends_at, duration_sec, after_set_uid, paused_remaining_ms } = val
  const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
  if (typeof rest_id !== 'string' || !rest_id || typeof after_set_uid !== 'string' || !finite(duration_sec)) return null
  if (finite(paused_remaining_ms) && paused_remaining_ms > 0) return { rest_id, ends_at: null, duration_sec, after_set_uid, paused_remaining_ms }
  return finite(ends_at) ? { rest_id, ends_at, duration_sec, after_set_uid } : null
}

function parseParked(raw: string | null): types.ActiveSession[] {
  if (!raw) return []
  let val: unknown
  try {
    val = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(val)) return []
  const byOwner: types.ActiveSession[] = []
  for (const item of val) {
    const session = readableSession(item)
    if (!session?.owner) continue
    const at = byOwner.findIndex(p => sameOwner(p.owner, session.owner))
    if (at >= 0) byOwner[at] = session
    else byOwner.push(session)
  }
  return byOwner
}

function parseSession(raw: string | null): { session: types.ActiveSession; minted: boolean } | null {
  if (!raw) return null
  let val: unknown
  try {
    val = JSON.parse(raw)
  } catch {
    return null
  }
  const hadId = isRecord(val) && typeof val.client_id === 'string' && !!val.client_id
  const sets = isActiveSession(val) ? val.exercises : null
  const session = readableSession(val)
  if (!session) return null
  return { session, minted: !hadId || session.exercises !== sets }
}

function parseGymUi(raw: string | null): GymUiState | null {
  if (!raw) return null
  let val: unknown
  try {
    val = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(val)) return null
  const phase = val.phase
  // Saved on the overview this version no longer has: the caller picks the place.
  if (phase === 'overview') return null
  const idx = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : 0)
  return {
    phase: phase === 'exercise-info' ? phase : 'exercise',
    // A non-finite index indexes past the array and reads undefined downstream.
    exIdx: idx(val.exIdx),
    setIdx: idx(val.setIdx),
  }
}

export interface WorkoutSessionStore {
  session: types.ActiveSession | null
  gymOpen: boolean
  gymPhase: GymPhase
  gymExIdx: number
  gymSetIdx: number
  // Async-storage adaptation (web reads localStorage synchronously at module load;
  // the mobile StorageAdapter can't) — state starts empty and hydrate() restores the
  // persisted session, gym UI and the rest that was on, once at app startup.
  isHydrated: boolean
  hydrate: () => Promise<void>
  startSession: (name: string, exercises: types.ActiveSessionExercise[], programId?: number, programDayId?: number, plan?: types.SessionPlan) => void
  restoreSession: (session: types.ActiveSession) => void
  updateSet: (exIdx: number, setIdx: number, field: SetUpdateField, val: number) => void
  /** True while a grip is held: its changes are saved at most once a second, and on release. */
  holdSaves: (on: boolean) => void
  completeSet: (exIdx: number, setIdx: number) => void
  // Takes back the last ticked set, wherever it now is, with the rest that tick ended. Returns
  // where that set is, or null when there was nothing to take back (or it has been removed).
  undoLast: () => { exIdx: number; setIdx: number; restored?: boolean } | null
  // The set options menu. Neither renumbers or reorders: set_number stays positional.
  setWarmup: (exIdx: number, setIdx: number, on: boolean) => void
  // undefined clears; the value is clamped to 0..10 and rounded to a half step.
  setRpe: (exIdx: number, setIdx: number, rpe: number | undefined) => void
  // Set stopwatch (gym mode): one set at a time carries timer_started_at; elapsed is
  // always derived from that stamp, so it survives minimize and relaunch.
  startSetTimer: (exIdx: number, setIdx: number) => void
  stopSetTimer: (exIdx: number, setIdx: number) => void
  updateExerciseNotes: (exIdx: number, notes: string) => void
  /** "I'm set up" on an exercise shown first. The first one starts the clock: looking is not training. */
  setUp: (exerciseId: number) => void
  /** The person goes on with a workout that was offered an earlier end (leftOpenEnd). */
  keepGoing: () => void
  // A tracking type changed on the exercise's page: every row of that exercise in the running
  // session takes it, so the inputs follow. Logged values stay; a stopwatch on a set that no
  // longer has a time field is dropped, since nothing could stop it.
  setExerciseTrackingType: (exerciseId: number, trackingType: string) => void
  // The how-to a session started without (steps and the movement's end picture): a listed program
  // carries it for the due day only. Only what an exercise lacks is taken.
  fillInstructions: (steps: ReadonlyMap<number, string[]>, endPictures?: ReadonlyMap<number, string>) => void
  addSet: (exIdx: number) => void
  removeSet: (exIdx: number, setIdx: number) => void
  addExercise: (ex: types.ActiveSessionExercise) => void
  /** Returns the Undo: the exercise back where it stood, its superset with it. */
  removeExercise: (exIdx: number) => (() => void) | undefined
  // Another exercise for the sets still to do (swapInSession). Returns its row, or null.
  swapExercise: (exIdx: number, exercise: types.Exercise) => number | null
  moveExercise: (from: number, to: number) => void
  linkWithNext: (exIdx: number) => void
  unlinkFromNext: (exIdx: number) => void
  /** `endedAt` (epoch ms) is when the workout ended, where that is not now. */
  buildPayload: (endedAt?: number) => any
  cancelSession: () => void
  // The workout is safe elsewhere: nothing of it is kept for a relaunch, and it stays in sight until
  // cancelSession, for the page that opens over it.
  letGo: () => void
  // The one place that decides whose session is in the slot: the signed-in account's, or none.
  // Another account's goes to the parked list and comes back when its owner signs in again.
  syncOwner: () => Promise<void>
  openGym: () => void
  minimizeGym: () => void
  setGymState: (phase: GymPhase, exIdx: number, setIdx: number) => void
  setExerciseRest: (exIdx: number, secs: number) => void
  // Rest timer. Kept under REST_KEY as the instant it ends and the set it follows, never inside
  // the workout, so a relaunch finds it still counting; one that ran out while the app was away
  // comes back with its end in the past: over.
  /** Names this rest for a button outside the app; null exactly when no rest is on. */
  restId: string | null
  restEndsAt: number | null
  restDurationSec: number | null
  restExIdx: number | null
  restSetIdx: number | null
  // When paused, restEndsAt is nulled and the frozen remaining time is parked here
  // (ms). This is the single "paused" flag: paused iff restPausedRemainingMs != null.
  restPausedRemainingMs: number | null
  // The rest ran out while the app was closed and the workout screen has not shown it yet: its
  // "rest over" is not counted down until it has (useRestTimer).
  restUnseen: boolean
  seeRest: () => void
  startRest: (durationSec: number, exIdx: number, setIdx: number) => void
  adjustRest: (deltaSec: number) => void
  pauseRest: () => void
  resumeRest: () => void
  clearRest: () => void
  // Takes in what was pressed outside the app (applyRemoteActions). Resolves once the session and
  // the rest are written to storage: only then may the caller tell native to forget those actions.
  absorbRemote: (
    actions: readonly RemoteAction[],
    deps: { restAfter: (session: types.ActiveSession, setUid: string) => number },
  ) => Promise<{ outcomes: { id: string; outcome: RemoteOutcome }[]; ackedSeq: number }>
}

type RestFields = Pick<WorkoutSessionStore, 'session' | 'restId' | 'restEndsAt' | 'restDurationSec' | 'restExIdx' | 'restSetIdx' | 'restPausedRemainingMs'>

// The rest that is on, named by the set it follows; null when none is.
export function runningRestOf(s: RestFields): RunningRest | null {
  if (!s.session || s.restId == null || s.restDurationSec == null || s.restExIdx == null || s.restSetIdx == null) return null
  if (s.restEndsAt == null && s.restPausedRemainingMs == null) return null
  const uid = s.session.exercises[s.restExIdx]?.sets[s.restSetIdx]?.uid
  if (!uid) return null
  return {
    rest_id: s.restId, ends_at: s.restEndsAt, duration_sec: s.restDurationSec, after_set_uid: uid,
    ...(s.restPausedRemainingMs != null && { paused_remaining_ms: s.restPausedRemainingMs }),
  }
}

// The store's fields for a rest, or the cleared ones when its set is gone.
function restFields(session: types.ActiveSession | null, rest: RunningRest | null) {
  const at = session && rest ? findSetByUid(session.exercises, rest.after_set_uid) : null
  if (!rest || !at) return CLEARED_REST
  return {
    restId: rest.rest_id, restEndsAt: rest.ends_at, restDurationSec: rest.duration_sec,
    restExIdx: at.exIdx, restSetIdx: at.setIdx, restPausedRemainingMs: rest.paused_remaining_ms ?? null,
  }
}

// All rest-timer fields nulled — the single "no active rest" state, reused wherever
// rest is cleared (clearRest, cancelSession, and structural edits that invalidate the
// positional restExIdx/restSetIdx).
const CLEARED_REST = {
  restId: null, restEndsAt: null, restDurationSec: null, restExIdx: null, restSetIdx: null, restPausedRemainingMs: null,
  restUnseen: false,
} as const

// Factory — bind the store to a platform storage adapter (no API client: the store
// only builds the finish payload; the caller posts it). Mirrors createThemeStore.
export interface WorkoutSessionDeps {
  // Who is signed in on which server; null while signed out or not yet known, which means "change nothing".
  owner?: () => types.SessionOwner | null
  // Who is training, as known right now: workouts finished (null when not known) and the experience
  // they gave (undefined when settings have not been read). Kept on the session from its start.
  lifter?: () => { finished: number | null; experience: string | undefined }
  // "Last time" as held right now, for the row "Add set" appends.
  lastTimes?: () => LastTimes
}

export function createWorkoutSession(storage: StorageAdapter, deps: WorkoutSessionDeps = {}) {
  // Fire-and-forget persistence: actions keep the web's synchronous signatures, and
  // Zustand state is the read model — storage is only the crash/relaunch backup.
  // While a grip is held the numbers change several times a second: they are written at most once a
  // second, and when it is let go.
  let holding = false
  let wroteAt = 0
  let unwritten = false
  // The returned promise says whether the write landed, for the one caller that must know (absorbRemote).
  const saveLocal = (session: types.ActiveSession | null): Promise<boolean> => {
    wroteAt = Date.now()
    unwritten = false
    const write = session ? storage.set(WORKOUT_SESSION_KEY, JSON.stringify(session)) : storage.remove(WORKOUT_SESSION_KEY)
    return write.then(() => true, () => false)
  }
  // Undefined after a write that failed, so that the same rest is written again.
  let restWritten: string | null | undefined = null
  let restWrite: Promise<boolean> = Promise.resolve(true)
  // Resolves when what was last asked for is in storage, also when this call had nothing new to write.
  const saveRest = (rest: RunningRest | null): Promise<boolean> => {
    const raw = rest ? JSON.stringify(rest) : null
    if (raw !== restWritten) {
      restWritten = raw
      restWrite = (raw ? storage.set(REST_KEY, raw) : storage.remove(REST_KEY))
        .then(() => true, () => { if (restWritten === raw) restWritten = undefined; return false })
    }
    return restWrite
  }

  const saveGymUi = (s: GymUiState) => {
    void storage.set(GYM_UI_KEY, JSON.stringify(s))
  }

  // The highest press whose effect is in storage, and the workout that was let go after finishing.
  let ackable = 0
  let finished: string | undefined

  let ownerChain: Promise<void> = Promise.resolve()

  // Which sets a run of weight changes carries along. Chosen at the first change and kept while
  // nothing else touches that exercise's sets (`sets` is the array the last change left), so
  // typing 1, 18, 185 does not pick up a set that happens to be 18 on the way.
  let carry: { sets: types.ActiveSessionSet[]; setIdx: number; followers: number[] } | null = null

  // Memory only. Keyed by the log_id of the tick that ended the rest.
  const endedRests = new Map<string, EndedRest>()

  const store = create<WorkoutSessionStore>((set, get) => ({
    session: null,
    gymOpen: false,
    gymPhase: DEFAULT_GYM_UI.phase,
    gymExIdx: DEFAULT_GYM_UI.exIdx,
    gymSetIdx: DEFAULT_GYM_UI.setIdx,
    isHydrated: false,
    ...CLEARED_REST,

    hydrate: async () => {
      const [sessionRaw, gymRaw, restRaw] = await Promise.all([
        storage.get(WORKOUT_SESSION_KEY),
        storage.get(GYM_UI_KEY),
        storage.get(REST_KEY),
      ])
      const parsed = parseSession(sessionRaw)
      const session = parsed?.session ?? null
      const gym = parseGymUi(gymRaw) ?? openingAt(session)
      // An unreadable session is dropped from storage too, so the next boot is clean
      // rather than re-parsing the same corrupt value forever.
      if (sessionRaw && !session) void storage.remove(WORKOUT_SESSION_KEY)
      // Persist the id parseSession just made, or the next boot would make another.
      else if (session && parsed?.minted) saveLocal(session)
      // A rest comes back while its set is still there and no stopwatch runs. The end is an
      // instant, so the time the app was away has passed; one that ran out meanwhile comes back
      // with its end in the past: over, and not yet seen.
      const kept = parseRest(restRaw)
      restWritten = restRaw
      ackable = session?.remote_seq ?? 0
      const timing = !!session?.exercises.some((ex) => ex.sets.some((s) => s.timer_started_at != null))
      // With the clock set back the end lies further off than the rest is long.
      const rest = !kept || timing ? null : kept.ends_at == null ? kept : { ...kept, ends_at: Math.min(kept.ends_at, Date.now() + kept.duration_sec * 1000) }
      const fields = restFields(session, rest)
      const restUnseen = fields.restEndsAt != null && fields.restEndsAt <= Date.now()
      // Deliberately does NOT touch gymOpen (the user decides per-launch whether the gym sheet is
      // expanded).
      // How to was for reading then: the app comes back on the plate. Minimising keeps it, as nothing
      // is read again.
      set({ session, gymPhase: 'exercise', gymExIdx: gym.exIdx, gymSetIdx: gym.setIdx, isHydrated: true, ...fields, restUnseen })
      await get().syncOwner()
    },

    syncOwner: () => {
      const me = deps.owner?.() ?? null
      const { isHydrated, session: current } = get()
      if (!isHydrated || !me) return Promise.resolve()
      if (current && !current.owner) {
        const claimed = { ...current, owner: me }
        saveLocal(claimed)
        set({ session: claimed })
        return Promise.resolve()
      }
      const mineInSlot = !!current && sameOwner(current.owner, me)
      const outgoing = current && !mineInSlot ? current : null
      // Before any await: no render may show the other account's workout.
      if (outgoing) {
        set({ session: null, gymOpen: false, gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0, ...CLEARED_REST })
      }
      const writeParked = (list: types.ActiveSession[]) =>
        list.length ? storage.set(PARKED_SESSIONS_KEY, JSON.stringify(list)) : storage.remove(PARKED_SESSIONS_KEY)
      const run = async () => {
        let parked = parseParked(await storage.get(PARKED_SESSIONS_KEY))
        if (mineInSlot) {
          if (parked.some(p => sameOwner(p.owner, me))) await writeParked(parked.filter(p => !sameOwner(p.owner, me)))
          return
        }
        if (outgoing) {
          parked = [...parked.filter(p => !sameOwner(p.owner, outgoing.owner)), outgoing]
          await writeParked(parked)
        }
        // Someone else signed in again while this was writing: their own sync runs next.
        if (!sameOwner(deps.owner?.(), me) || get().session) return
        const mine = parked.find(p => sameOwner(p.owner, me))
        if (!mine) {
          await Promise.all([storage.remove(WORKOUT_SESSION_KEY), storage.remove(GYM_UI_KEY)])
          return
        }
        set({ session: mine })
        await storage.set(WORKOUT_SESSION_KEY, JSON.stringify(mine))
        await storage.remove(GYM_UI_KEY)
        await writeParked(parked.filter(p => p !== mine))
      }
      ownerChain = ownerChain.then(run).catch(() => {})
      return ownerChain
    },

    // No rest while a set stopwatch runs: the person is mid-set.
    startRest: (durationSec, exIdx, setIdx) => {
      if (get().session?.exercises.some(ex => ex.sets.some(s => s.timer_started_at != null))) return
      set({ restId: uuidV4(), restEndsAt: Date.now() + durationSec * 1000, restDurationSec: durationSec, restExIdx: exIdx, restSetIdx: setIdx, restPausedRemainingMs: null, restUnseen: false })
    },
    adjustRest: (deltaSec) => set(state => {
      const nextDuration = Math.max(1, (state.restDurationSec ?? 0) + deltaSec)
      // Adjusting while paused shifts the parked remaining time, not a live end stamp.
      if (state.restPausedRemainingMs != null) {
        const nextMs = state.restPausedRemainingMs + deltaSec * 1000
        // Adjusted to zero while paused → finish it: unpause into the completed
        // state (restEndsAt = now → countdown reads 0 → done → auto-dismiss), so it
        // never sticks at "0:00 · paused" with no completion path.
        if (nextMs <= 0) return { restPausedRemainingMs: null, restEndsAt: Date.now(), restDurationSec: nextDuration }
        return { restPausedRemainingMs: nextMs, restDurationSec: nextDuration }
      }
      if (state.restEndsAt == null) return {}
      return {
        restEndsAt: Math.max(Date.now(), state.restEndsAt + deltaSec * 1000),
        restDurationSec: nextDuration,
      }
    }),
    // Freeze the countdown: park the remaining time and null the live end stamp so
    // the countdown hook (wherever mounted) stops ticking.
    pauseRest: () => set(state => {
      if (state.restEndsAt == null || state.restPausedRemainingMs != null) return {}
      return { restPausedRemainingMs: Math.max(0, state.restEndsAt - Date.now()), restEndsAt: null }
    }),
    resumeRest: () => set(state => {
      if (state.restPausedRemainingMs == null) return {}
      return { restEndsAt: Date.now() + state.restPausedRemainingMs, restPausedRemainingMs: null }
    }),
    clearRest: () => set({ ...CLEARED_REST }),
    seeRest: () => { if (get().restUnseen) set({ restUnseen: false }) },

    openGym: () => set({ gymOpen: true }),
    minimizeGym: () => set({ gymOpen: false }),
    setGymState: (gymPhase, gymExIdx, gymSetIdx) => {
      saveGymUi({ phase: gymPhase, exIdx: gymExIdx, setIdx: gymSetIdx })
      set({ gymPhase, gymExIdx, gymSetIdx })
    },

    startSession: (name, exercises, programId, programDayId, plan) => {
      const owner = deps.owner?.()
      const { finished, experience } = deps.lifter?.() ?? {}
      const session: types.ActiveSession = {
        name,
        started_at: new Date().toISOString(),
        tz_offset_minutes: utcOffsetMinutes(),
        client_id: uuidV4(),
        exercises: ensureSetUids(exercises),
        program_id: programId,
        program_day_id: programDayId,
        ...(plan && { plan }),
        ...(finished != null && { finished_before: finished }),
        ...(experience !== undefined && { experience }),
        ...(owner && { owner }),
      }
      saveLocal(session)
      const gym = openingAt(session)
      saveGymUi(gym)
      set({ session, gymPhase: gym.phase, gymExIdx: gym.exIdx, gymSetIdx: gym.setIdx })
    },

    // Put a previously-captured session back verbatim (preserves started_at + logged
    // sets) — powers "Undo" after a discard. Unlike startSession it starts nothing new.
    // A snapshot another account made (an Undo toast left over from before a sign-out) is
    // refused: restoring it would hand that account's workout to whoever is signed in now.
    restoreSession: (snapshot) => {
      finished = undefined
      const owner = deps.owner?.()
      if (owner && snapshot.owner && !sameOwner(snapshot.owner, owner)) return
      const session = { ...snapshot, ...(owner && { owner }), exercises: ensureSetUids(snapshot.exercises) }
      saveLocal(session)
      // Brought back from nothing, it opens where there is still something to do.
      const gym = get().session ? null : openingAt(session)
      set({ session, ...(gym && { gymExIdx: gym.exIdx, gymSetIdx: gym.setIdx }) })
    },

    updateSet: (exIdx, setIdx, field, val) => {
      const session = get().session
      const row = session?.exercises[exIdx]
      const changed = row?.sets[setIdx]
      if (!session || !row || !changed) return
      // A new working weight is also for the sets still to come that had the same one. Reps are
      // about this set only, and so is a correction to a set already done.
      const carries = field === 'actual_weight' && setInputs(trackingTypeOf(row.exercise)).weight
        && !changed.completed && !changed.is_warmup
      const sameRun = carry?.sets === row.sets
      const followers = !carries ? []
        : sameRun && carry!.setIdx === setIdx ? carry!.followers
          : row.sets.flatMap((s, j) => (j > setIdx && !s.completed && !s.is_warmup && sameLoad(s, changed) ? [j] : []))
      const sets = row.sets.map((s, j) => (j === setIdx || followers.includes(j) ? { ...s, [field]: val } : s))
      if (carries) carry = { sets, setIdx, followers }
      // Reps or time changed in between: the run of weight changes goes on.
      else if (sameRun && field !== 'actual_weight') carry = { ...carry!, sets }
      const updated = { ...session, exercises: session.exercises.map((ex, i) => (i === exIdx ? { ...ex, sets } : ex)) }
      if (holding && Date.now() - wroteAt < HELD_SAVE_MS) unwritten = true
      else saveLocal(updated)
      set({ session: updated })
    },

    holdSaves: (on) => {
      holding = on
      if (on) wroteAt = Date.now()
      else if (unwritten) saveLocal(get().session)
    },

    setWarmup: (exIdx, setIdx, on) => {
      const session = get().session
      if (!session) return
      const exercises = session.exercises.map((ex, i) =>
        i !== exIdx ? ex : { ...ex, sets: ex.sets.map((s, j) => (j === setIdx ? { ...s, is_warmup: on } : s)) },
      )
      const updated = { ...session, exercises }
      saveLocal(updated)
      set({ session: updated })
    },

    setRpe: (exIdx, setIdx, rpe) => {
      const session = get().session
      if (!session) return
      const value = normaliseRpe(rpe)
      const exercises = session.exercises.map((ex, i) =>
        i !== exIdx ? ex : {
          ...ex,
          sets: ex.sets.map((s, j) => {
            if (j !== setIdx) return s
            const { rpe: _drop, ...rest } = s
            return value ? { ...rest, rpe: value } : rest
          }),
        },
      )
      const updated = { ...session, exercises }
      saveLocal(updated)
      set({ session: updated })
    },

    completeSet: (exIdx, setIdx) => {
      const session = get().session
      if (!session) return
      const now = Date.now()
      const toggled = session.exercises[exIdx]?.sets[setIdx]
      if (!toggled) return
      if (!toggled.completed) {
        const logId = uuidV4()
        const { restExIdx, restSetIdx, restDurationSec, restEndsAt, restPausedRemainingMs } = get()
        const restingLogId = restExIdx == null || restSetIdx == null ? undefined : session.exercises[restExIdx]?.sets[restSetIdx]?.log_id
        if (restingLogId && restDurationSec != null) {
          endedRests.set(logId, { restingLogId, durationSec: restDurationSec, endsAt: restEndsAt, pausedMs: restPausedRemainingMs })
        }
        const updated = tickSet(session, exIdx, setIdx, now, logId)
        saveLocal(updated)
        set({ session: updated })
        return
      }
      const logId = toggled.log_id
      if (logId) endedRests.delete(logId)
      const exercises = session.exercises.map((ex, i) => (i !== exIdx ? ex : {
        ...ex,
        sets: ex.sets.map((s, j) => {
          if (j !== setIdx) return s
          const { log_id: _old, done_at: _was, ...plain } = s
          return { ...plain, completed: false }
        }),
      }))
      const updated = { ...session, exercises, logged: loggedIds(session).filter((id) => id !== logId) }
      saveLocal(updated)
      set({ session: updated })
    },

    undoLast: () => {
      const session = get().session
      const logged = session ? loggedIds(session) : []
      const logId = logged[logged.length - 1]
      if (!session || !logId) return null
      const gone = session.removed?.find((r) => r.id === logId)
      if (gone) {
        const rest = { ...session, logged: logged.slice(0, -1), removed: session.removed!.filter((r) => r !== gone) }
        const exIdx = session.exercises[gone.exIdx]?.exercise_id === gone.exercise_id
          ? gone.exIdx : session.exercises.findIndex((e) => e.exercise_id === gone.exercise_id)
        // Its exercise has gone too: there is nowhere to put it, so the one before is what is undone.
        if (exIdx < 0) {
          set({ session: rest })
          return get().undoLast()
        }
        const sets = [...session.exercises[exIdx].sets]
        const setIdx = Math.min(gone.setIdx, sets.length)
        sets.splice(setIdx, 0, gone.set)
        const updated = { ...rest, exercises: session.exercises.map((ex, i) => (i !== exIdx ? ex : { ...ex, sets: sets.map((s, j) => ({ ...s, set_number: j + 1 })) })) }
        saveLocal(updated)
        const { restExIdx, restSetIdx } = get()
        set({ session: updated, ...(restExIdx === exIdx && restSetIdx != null && restSetIdx >= setIdx && { restSetIdx: restSetIdx + 1 }) })
        return { exIdx, setIdx, restored: true }
      }
      const at = findLogged(session.exercises, logId)
      const ended = endedRests.get(logId)
      endedRests.delete(logId)
      const exercises = !at ? session.exercises : session.exercises.map((ex, i) =>
        i !== at.exIdx ? ex : {
          ...ex,
          sets: ex.sets.map((s, j) => {
            if (j !== at.setIdx) return s
            const { log_id: _drop, done_at: _was, ...rest } = s
            return { ...rest, completed: false }
          }),
        },
      )
      const updated = { ...session, exercises, logged: logged.slice(0, -1) }
      saveLocal(updated)
      // Its exercise has gone: nothing to take back there, so the one before is what is undone.
      if (!at) {
        set({ session: updated })
        return get().undoLast()
      }
      const { restExIdx, restSetIdx, restEndsAt, restPausedRemainingMs } = get()
      const resting = restEndsAt != null || restPausedRemainingMs != null
      const ownRest = resting && restExIdx != null && restSetIdx != null && session.exercises[restExIdx]?.sets[restSetIdx]?.log_id === logId
      // A rest that some other set started is still right: leave it running.
      if (resting && !ownRest) {
        set({ session: updated })
        return at
      }
      const from = ended && findLogged(exercises, ended.restingLogId)
      const left = !!ended && (ended.pausedMs != null || (ended.endsAt ?? 0) > Date.now())
      const timing = exercises.some((ex) => ex.sets.some((s) => s.timer_started_at != null))
      set({
        session: updated,
        ...CLEARED_REST,
        ...(from && left && !timing && {
          restId: uuidV4(), restEndsAt: ended.endsAt, restPausedRemainingMs: ended.pausedMs, restDurationSec: ended.durationSec,
          restExIdx: from.exIdx, restSetIdx: from.setIdx,
        }),
      })
      return at
    },

    setUp: (exerciseId) => {
      const session = get().session
      if (!session || session.looked?.includes(exerciseId)) return
      const begun = !!session.looked?.length || session.exercises.some((ex) => ex.sets.some((s) => s.completed))
      const updated = {
        ...session,
        looked: [...(session.looked ?? []), exerciseId],
        ...(!begun && { started_at: new Date().toISOString(), tz_offset_minutes: utcOffsetMinutes() }),
      }
      saveLocal(updated)
      set({ session: updated })
    },

    startSetTimer: (exIdx, setIdx) => {
      const session = get().session
      if (!session) return
      // Already running: a second start (a double tap) must not move the stamp.
      if (session.exercises[exIdx]?.sets[setIdx]?.timer_started_at != null) return
      const now = Date.now()
      const exercises = session.exercises.map((ex, i) => ({
        ...ex,
        sets: ex.sets.map((s, j) => {
          if (i === exIdx && j === setIdx) return { ...s, timer_started_at: now }
          if (s.timer_started_at == null) return s
          const { timer_started_at, ...rest } = s
          return { ...rest, duration: elapsedSeconds(timer_started_at, s.duration, now) }
        }),
      }))
      const updated = { ...session, exercises }
      saveLocal(updated)
      set({ session: updated, ...CLEARED_REST })
    },

    stopSetTimer: (exIdx, setIdx) => {
      const session = get().session
      if (!session) return
      const exercises = session.exercises.map((ex, i) =>
        i !== exIdx ? ex : {
          ...ex,
          sets: ex.sets.map((s, j) => {
            if (j !== setIdx || s.timer_started_at == null) return s
            const { timer_started_at, ...rest } = s
            return { ...rest, duration: elapsedSeconds(timer_started_at, s.duration) }
          }),
        }
      )
      const updated = { ...session, exercises }
      saveLocal(updated)
      set({ session: updated })
    },

    setExerciseTrackingType: (exerciseId, trackingType) => {
      const session = get().session
      if (!session || !session.exercises.some((ex) => ex.exercise_id === exerciseId)) return
      const timed = setInputs(trackingTypeOf({ tracking_type: trackingType })).duration
      const exercises = session.exercises.map((ex) => {
        if (ex.exercise_id !== exerciseId) return ex
        return {
          ...ex,
          exercise: { ...ex.exercise, tracking_type: trackingType },
          sets: timed ? ex.sets : ex.sets.map(({ timer_started_at: _drop, ...rest }) => rest),
        }
      })
      const updated = { ...session, exercises }
      saveLocal(updated)
      set({ session: updated })
    },

    fillInstructions: (steps, endPictures) => {
      const session = get().session
      if (!session) return
      let changed = false
      const exercises = session.exercises.map((ex) => {
        const instructions = ex.exercise.instructions?.length ? undefined : steps.get(ex.exercise_id)
        const image_url_end = ex.exercise.image_url_end ? undefined : endPictures?.get(ex.exercise_id)
        if (!instructions?.length && !image_url_end) return ex
        changed = true
        return { ...ex, exercise: { ...ex.exercise, ...(instructions?.length ? { instructions } : {}), ...(image_url_end ? { image_url_end } : {}) } }
      })
      if (!changed) return
      const updated = { ...session, exercises }
      saveLocal(updated)
      set({ session: updated })
    },

    keepGoing: () => {
      const session = get().session
      if (!session) return
      const updated = { ...session, resumed_at: Date.now() }
      saveLocal(updated)
      set({ session: updated })
    },

    updateExerciseNotes: (exIdx, notes) => {
      const session = get().session
      if (!session) return
      const exercises = session.exercises.map((ex, i) => i !== exIdx ? ex : { ...ex, notes })
      const updated = { ...session, exercises }
      saveLocal(updated)
      set({ session: updated })
    },

    setExerciseRest: (exIdx, secs) => {
      const session = get().session
      if (!session) return
      const exercises = session.exercises.map((ex, i) => i !== exIdx ? ex : { ...ex, rest_seconds: secs })
      const updated = { ...session, exercises }
      saveLocal(updated)
      set({ session: updated })
    },

    addSet: (exIdx) => {
      const session = get().session
      if (!session) return
      const exercises = session.exercises.map((ex, i) => {
        if (i !== exIdx) return ex
        // The next set starts from the last working set: a warm-up's lighter load is not the target.
        const last = [...ex.sets].reverse().find((s) => !s.is_warmup) ?? ex.sets[ex.sets.length - 1]
        const copy: types.ActiveSessionSet = {
          ...blankSessionSet(ex.sets.length + 1),
          target_reps: last?.target_reps ?? 0,
          target_weight: last?.target_weight ?? 0,
          ...(last?.target_duration ? { target_duration: last.target_duration } : {}),
          ...(last?.target_distance ? { target_distance: last.target_distance } : {}),
          ...(last?.target_from_last ? { target_from_last: true } : {}),
          actual_reps: last?.actual_reps ?? 0,
          actual_weight: last?.actual_weight ?? 0,
          is_warmup: false,
        }
        const added = last && !last.is_warmup ? addedSet(session.exercises, i, last, copy, deps.lastTimes?.() ?? {}) : copy
        return { ...ex, sets: [...ex.sets, added] }
      })
      const updated = { ...session, exercises: ensureSetUids(exercises) }
      saveLocal(updated)
      set({ session: updated })
    },

    removeSet: (exIdx, setIdx) => {
      const session = get().session
      if (!session) return
      const exercises = session.exercises.map((ex, i) => {
        if (i !== exIdx) return ex
        const newSets = ex.sets
          .filter((_, j) => j !== setIdx)
          .map((s, j) => ({ ...s, set_number: j + 1 }))
        return { ...ex, sets: newSets }
      })
      const updated = { ...session, exercises }
      const out = session.exercises[exIdx]?.sets[setIdx]
      // Kept for Undo, done or not: typed numbers come back with it. A running stopwatch is stopped.
      if (out) {
        const id = uuidV4()
        const { timer_started_at, ...stopped } = out
        const kept = timer_started_at == null ? out : { ...stopped, duration: elapsedSeconds(timer_started_at, out.duration) }
        updated.logged = [...loggedIds(session).filter((logId) => logId !== out.log_id), id]
        updated.removed = [...(session.removed ?? []), { id, exercise_id: session.exercises[exIdx].exercise_id, exIdx, setIdx, set: kept }]
      }
      saveLocal(updated)
      // A running rest follows its set. It ends with that set, or with nothing left to rest for.
      const { restExIdx, restSetIdx } = get()
      const own = restExIdx === exIdx && restSetIdx != null
      const over = (own && restSetIdx === setIdx) || nextOpenExercise(exercises) < 0
      set({ session: updated, ...(over ? CLEARED_REST : own && restSetIdx > setIdx && { restSetIdx: restSetIdx - 1 }) })
    },

    addExercise: (ex) => {
      const session = get().session
      if (!session) return
      const updated = { ...session, exercises: ensureSetUids(normaliseSupersets([...session.exercises, ex])) }
      saveLocal(updated)
      set({ session: updated })
    },

    removeExercise: (exIdx) => {
      const session = get().session
      if (!session) return
      const gone = session.exercises[exIdx]
      if (!gone) return
      const updated = { ...session, exercises: normaliseSupersets(session.exercises.filter((_, i) => i !== exIdx)) }
      saveLocal(updated)
      // filter() shifts exercise indices, invalidating the positional restExIdx — cancel
      // the (ephemeral) rest so it can't collapse controls on the wrong exercise.
      set({ session: updated, ...CLEARED_REST })
      const groups = session.exercises.map((ex) => ex.superset_group)
      const kept = session.exercises.filter((_, i) => i !== exIdx).map((ex) => ex.exercise_id).join()
      return () => {
        const now = get().session
        // Not by its start: that moves when a first exercise is looked at.
        if (!now || now.client_id !== session.client_id) return
        const rows = [...now.exercises]
        const at = Math.min(exIdx, rows.length)
        // As it is now it keeps what was ticked since; its supersets come back while the others stand as they did.
        const same = rows.map((ex) => ex.exercise_id).join() === kept
        rows.splice(at, 0, gone)
        const back = { ...now, exercises: normaliseSupersets(same ? rows.map((ex, i) => ({ ...ex, superset_group: groups[i] })) : rows) }
        saveLocal(back)
        set({ session: back, ...CLEARED_REST })
      }
    },

    swapExercise: (exIdx, exercise) => {
      const { session, restExIdx, restSetIdx } = get()
      const swapped = session && swapInSession(session.exercises, exIdx, exercise, deps.lastTimes?.() ?? {})
      if (!session || !swapped) return null
      const updated = { ...session, exercises: ensureSetUids(swapped.exercises) }
      saveLocal(updated)
      // A running rest follows its set, which may now stand in another row.
      const resting = restExIdx == null || restSetIdx == null ? undefined : session.exercises[restExIdx]?.sets[restSetIdx]?.log_id
      const to = resting ? findLogged(updated.exercises, resting) : null
      const gym: GymUiState = { phase: 'exercise', exIdx: swapped.at, setIdx: 0 }
      saveGymUi(gym)
      set({
        session: updated, gymPhase: gym.phase, gymExIdx: gym.exIdx, gymSetIdx: gym.setIdx,
        ...(to ? { restExIdx: to.exIdx, restSetIdx: to.setIdx } : CLEARED_REST),
      })
      return swapped.at
    },

    // Sets are nested in their exercise, so they travel with it. The positional indices
    // that point into the list follow the exercise they belonged to: the gym screen keeps
    // showing the exercise it was on, and a running rest keeps counting for its own set.
    moveExercise: (from, to) => {
      const state = get()
      const session = state.session
      if (!session) return
      const moved = moveItem(session.exercises, from, to)
      if (moved === session.exercises) return
      const updated = { ...session, exercises: normaliseSupersets(moved) }
      saveLocal(updated)
      const gymExIdx = remapIndex(state.gymExIdx, from, to)
      saveGymUi({ phase: state.gymPhase, exIdx: gymExIdx, setIdx: state.gymSetIdx })
      set({
        session: updated,
        gymExIdx,
        restExIdx: state.restExIdx == null ? null : remapIndex(state.restExIdx, from, to),
      })
    },

    linkWithNext: (exIdx) => {
      const session = get().session
      if (!session) return
      const exercises = linkWithNext(session.exercises, exIdx)
      if (exercises === session.exercises) return
      const updated = { ...session, exercises }
      saveLocal(updated)
      set({ session: updated })
    },

    unlinkFromNext: (exIdx) => {
      const session = get().session
      if (!session) return
      const exercises = unlinkFromNext(session.exercises, exIdx)
      if (exercises === session.exercises) return
      const updated = { ...session, exercises }
      saveLocal(updated)
      set({ session: updated })
    },

    buildPayload: (endedAt) => {
      const session = get().session
      if (!session) return null
      const durationSec = Math.round(((endedAt ?? Date.now()) - new Date(session.started_at).getTime()) / 1000)
      return {
        name: session.name,
        notes: '',
        duration: durationSec,
        started_at: session.started_at,
        client_id: session.client_id,
        // Where the workout happened, captured at the start: a replay from another zone must not re-derive it.
        tz_offset_minutes: session.tz_offset_minutes ?? utcOffsetMinutes(session.started_at),
        program_id: session.program_id ?? null, // lets the backend auto-progress the routine (#40)
        program_day_id: session.program_day_id ?? null, // which cycle day this was — drives the due-day tracker
        // Only ticked sets are saved (a ticked set with empty fields means "did the target").
        // A partner with no ticked sets is dropped, so groups are re-normalised afterwards.
        exercises: normaliseSupersets(
          session.exercises
            .map(ex => {
              return { ex, done: (ex.sets ?? []).filter((s) => isSetSaved(s, trackingTypeOf(ex.exercise))) }
            })
            .filter(({ done }) => done.length > 0)
            .map(({ ex, done }) => ({ ex, done, superset_group: ex.superset_group ?? null })),
        )
          .map(({ ex, done, superset_group }) => {
            const inputs = setInputs(trackingTypeOf(ex.exercise))
            return {
            exercise_id: ex.exercise_id,
            notes: ex.notes,
            rest_seconds: ex.rest_seconds,
            superset_group,
            sets: done.map((s, i) => ({
              set_number: i + 1,
              ...(inputs.reps && { reps: s.actual_reps || s.target_reps }),
              ...(inputs.weight && { weight: s.actual_weight || s.target_weight }),
              ...(s.is_warmup != null && { is_warmup: s.is_warmup }),
              ...(s.rpe && { rpe: s.rpe }),
              ...sessionSetEffort(s, trackingTypeOf(ex.exercise)),
              program_set_id: s.program_set_id ?? null, // which routine target this set can progress (#40)
            })),
            }
          }),
      }
    },

    letGo: () => {
      finished = get().session?.client_id
      saveLocal(null)
      void storage.remove(GYM_UI_KEY)
      set(CLEARED_REST)
    },

    cancelSession: () => {
      saveLocal(null)
      void storage.remove(GYM_UI_KEY)
      set({
        session: null, gymOpen: false, gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0,
        ...CLEARED_REST,
      })
    },

    absorbRemote: async (actions, remoteDeps) => {
      const before = get()
      // Finished, and only not yet cleared from the screen: a press now must not write it back.
      const over = !!finished && before.session?.client_id === finished
      const result = applyRemoteActions(over ? { session: null, rest: null } : { session: before.session, rest: runningRestOf(before) }, actions, remoteDeps)
      const { session, rest } = result.state
      const answer = { outcomes: result.outcomes, ackedSeq: result.ackedSeq }
      if (!session) return answer
      // Also when nothing changed: a press taken in before may still not be saved.
      const written = saveLocal(session)
      // A set ticked from outside moves the app's cursor no more than one ticked in the list does.
      if (session !== before.session) set({ session, ...restFields(session, rest), ...(rest?.rest_id !== before.restId && { restUnseen: false }) })
      // The subscription below has started the rest's write by now; both have to land. What did not
      // is not acknowledged, so native keeps the press.
      const saved = await Promise.all([written, saveRest(runningRestOf(get()))])
      if (!saved.every(Boolean)) return { ...answer, ackedSeq: ackable }
      ackable = answer.ackedSeq
      return answer
    },
  }))

  // One writer for the rest, whatever changed it: a tick, a button, a set that moved or went.
  store.subscribe((state, prev) => {
    const same = state.session === prev.session && state.restId === prev.restId && state.restEndsAt === prev.restEndsAt
      && state.restDurationSec === prev.restDurationSec && state.restExIdx === prev.restExIdx
      && state.restSetIdx === prev.restSetIdx && state.restPausedRemainingMs === prev.restPausedRemainingMs
    if (!same) void saveRest(runningRestOf(state))
  })

  return store
}
