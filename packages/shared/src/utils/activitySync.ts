import type { StoreApi } from 'zustand'
import { runningRestOf, type WorkoutSessionStore } from '../stores/workoutSession'
import type * as types from '../types'
import { projectSnapshot, type ActivitySnapshot, type SnapshotFormat } from './activitySnapshot'
import { findSetByUid, type RemoteAction } from './remoteActions'

// What the platform must offer to show the running workout outside the app. On iOS it is the Live
// Activity module (apps/app/modules/workout-activity); the tests use a model of it.
export interface ActivityNative {
  /** The presses native has written down and JavaScript has not yet said it took in. */
  readActions(): Promise<RemoteAction[]>
  /** Draw this. Native may forget every action up to `ackedSeq`; later ones it applies on top. */
  publish(snapshot: ActivitySnapshot, ackedSeq: number): Promise<void>
  /** No workout is running: take the activity away and forget the log. */
  end(): Promise<void>
  /** The unit the card now shown was written in ('' for none or no card). */
  shownUnit?(): Promise<string>
}

export interface ActivitySync {
  /** Take in what was pressed outside, then show native the workout as it now is. Runs one at a time, in order. */
  sync(): Promise<void>
  stop(): void
}

// The one path between the session store and what native shows: every change in the app ends here,
// and so does every wake (app start, coming to the front, native's own "something was pressed").
// It always takes the log in first, so a snapshot never goes out that is behind a press.
export function createActivitySync(opts: {
  store: StoreApi<WorkoutSessionStore>
  native: ActivityNative
  /** Read at every sync: language, unit and settings may have changed. `kept` is the unit of the
   *  card now shown, for a moment when the app does not know its own (unitToShow). */
  format: (kept: string) => SnapshotFormat
  /** Milliseconds a change in the app may wait before it is shown; changes in between are shown together. */
  settleMs?: number
}): ActivitySync {
  const { store, native } = opts
  let rev = 0
  let shown: string | null = null
  let chain: Promise<void> = Promise.resolve()
  let timer: ReturnType<typeof setTimeout> | null = null
  let stopped = false
  let kept = ''

  const restAfter = (session: types.ActiveSession, setUid: string): number => {
    const at = findSetByUid(session.exercises, setUid)
    return at ? opts.format(kept).restAfter(session.exercises, at.exIdx, at.setIdx) : 0
  }

  const run = async () => {
    if (stopped || !store.getState().isHydrated) return
    kept = (await native.shownUnit?.().catch(() => '')) ?? ''
    const actions = await native.readActions()
    let acked = 0
    if (actions.length) acked = (await store.getState().absorbRemote(actions, { restAfter })).ackedSeq
    const state = store.getState()
    const snapshot = projectSnapshot({ session: state.session, rest: runningRestOf(state) }, rev + 1, opts.format(kept))
    if (!snapshot) {
      if (shown !== '') await native.end()
      shown = ''
      return
    }
    // With presses in the log, only what absorbRemote saved is acknowledged.
    if (!actions.length) acked = state.session?.remote_seq ?? 0
    // The same picture again, with nothing new taken in, would only spend the system's update budget.
    const key = JSON.stringify({ ...snapshot, rev: 0 })
    if (key === shown && !actions.length) return
    rev += 1
    await native.publish(snapshot, acked)
    shown = key
  }

  const sync = () => {
    if (timer) clearTimeout(timer)
    timer = null
    chain = chain.then(run).catch(() => {})
    return chain
  }

  const unsubscribe = store.subscribe((state, prev) => {
    const same = state.session === prev.session && state.isHydrated === prev.isHydrated && state.restId === prev.restId
      && state.restEndsAt === prev.restEndsAt && state.restPausedRemainingMs === prev.restPausedRemainingMs
      && state.restExIdx === prev.restExIdx && state.restSetIdx === prev.restSetIdx
    if (same || stopped) return
    // A workout starting or ending is shown at once; so is the rest. Numbers being typed can wait.
    const now = !state.session !== !prev.session || state.restId !== prev.restId || !opts.settleMs
    if (now) void sync()
    else if (!timer) timer = setTimeout(() => void sync(), opts.settleMs)
  })

  return {
    sync,
    stop: () => {
      stopped = true
      if (timer) clearTimeout(timer)
      unsubscribe()
    },
  }
}
