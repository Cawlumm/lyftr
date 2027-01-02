import type { ActiveSession, AttemptResult, OutboxEntry } from '@lyftr/shared'
import { newBestSets, todayStr, workoutDay } from '@lyftr/shared'
import { finishedOf, useFinished } from './finished'
import { daysTrained, keepDaysTrained, weekOnPhone } from './weekOnPhone'
import { phoneData, useAuthStore, useBests, useServerStore, useTrainingHistory, useWorkoutOutbox, useWorkoutSession } from './lyftr'
import { runQueuedSave, SAVE_WAIT_MS } from './queuedSave'
import { useWorkoutOutcome, type WorkoutOutcome } from './workoutOutcome'

// How long Finish waits for the server: the same wait every queued save gets.
export const FINISH_WAIT_MS = SAVE_WAIT_MS

export type FinishResult = 'saved' | 'queued'

export interface FinishDeps {
  session: () => { session: ActiveSession | null; buildPayload: (endedAt?: number) => Record<string, any> | null; cancelSession: () => void }
  outbox: {
    enqueue: (entry: OutboxEntry) => Promise<void>
    attempt: (clientId: string) => Promise<AttemptResult>
    remove: (clientId: string) => Promise<void>
  }
  identity: () => { userId: number | null; serverUrl: string }
  setOutcome: (o: WorkoutOutcome) => void
  now?: () => Date
  /** When the workout ended, where that is not now (leftOpenEnd). */
  endedAt?: number
  waitMs?: number
}

// The one Finish for both layouts. The workout is written to the outbox first, so it is on the
// phone before any request leaves; then the server gets FINISH_WAIT_MS to answer.
//   answered 2xx          -> 'saved', today's flow
//   our server refused it -> entry removed, the session stays, this throws (the sheet shows why)
//   anything else         -> 'queued': the session is cleared and the outbox uploads it later
// Throws without touching the session when the write to the outbox fails.
export async function runFinish(deps: FinishDeps): Promise<FinishResult> {
  const { session, buildPayload, cancelSession } = deps.session()
  const payload = buildPayload(deps.endedAt)
  const { userId, serverUrl } = deps.identity()
  if (!session || !payload || userId == null) throw new Error('nothing to finish')
  if (session.owner && (session.owner.user_id !== userId || session.owner.server_url !== serverUrl)) {
    throw new Error('this workout belongs to another account')
  }
  const clientId = String(payload.client_id ?? session.client_id ?? '')
  if (!clientId) throw new Error('workout has no client_id')

  const entry: OutboxEntry = {
    kind: 'workout.create',
    client_id: clientId,
    user_id: userId,
    server_url: serverUrl,
    payload,
    session,
    queued_at: (deps.now?.() ?? new Date()).toISOString(),
    attempts: 0,
    state: 'pending',
  }

  // The wait can outlive the sign-in: clear only the session that was finished, never one
  // an account switch put in the slot meanwhile.
  const clearFinished = () => {
    const now = deps.session().session
    if (!now || (now.client_id ?? clientId) === clientId) cancelSession()
  }

  const saved = await runQueuedSave(deps.outbox, entry, deps.waitMs ?? FINISH_WAIT_MS)
  if (saved.status === 'saved') {
    const { workout } = saved.sent
    deps.setOutcome({ kind: 'saved', workoutId: workout.id, clientId, progression: workout.progression })
    clearFinished()
    return 'saved'
  }
  deps.setOutcome({ kind: 'queued', clientId })
  clearFinished()
  return 'queued'
}

/** `waitMs` 0: kept on the phone and uploaded behind, for a page that must not wait. */
export async function finishWorkout(endedAt?: number, waitMs?: number): Promise<FinishResult> {
  const { session } = useWorkoutSession.getState()
  const finishedAt = endedAt ?? Date.now()
  // The larger of the two: the count on the session is from when it started.
  const before = Math.max(session?.finished_before ?? -1, useTrainingHistory.getState().finished ?? -1)
  const userId = useAuthStore.getState().user?.id ?? null
  // Read before the workout is let go: the finish page opens with no wait after it.
  const owner = userId == null ? null : { user_id: userId, server_url: useServerStore.getState().serverUrl }
  const trained = await daysTrained(owner)
  const weeksHeld = phoneData && useAuthStore.getState().place === 'phone' ? await phoneData.weeks.held().catch(() => null) : null
  const week = await weekOnPhone(owner, session ? workoutDay(session) : todayStr())
  const held = useBests.getState().bests
  const bestSets = session && held ? newBestSets(session, (id) => held.find((b) => b.exercise_id === id)) : undefined
  const result = await runFinish({
    // It stays in sight, under "Saving…", until its finish page is there and puts it away.
    session: () => { const { session: now, buildPayload, letGo } = useWorkoutSession.getState(); return { session: now, buildPayload, cancelSession: letGo } },
    outbox: useWorkoutOutbox.getState(),
    identity: () => ({ userId: useAuthStore.getState().user?.id ?? null, serverUrl: useServerStore.getState().serverUrl }),
    setOutcome: useWorkoutOutcome.getState().setOutcome,
    endedAt,
    waitMs,
  })
  useTrainingHistory.getState().noteFinished()
  if (session) {
    const { outcome } = useWorkoutOutcome.getState()
    const saved = outcome?.kind === 'saved' ? outcome : undefined
    // Only a count known to be zero is a first workout; an unknown one makes no claim.
    useFinished.getState().set(finishedOf(session, finishedAt, { week, trained, weeksHeld, first: before === 0, bests: bestSets?.size ?? null, bestSets, workoutId: saved?.workoutId, progression: saved?.progression }))
    if (owner && trained) void keepDaysTrained(owner, [...new Set([...trained, workoutDay(session)])])
    // The page says all the toast would: that it was saved, and that there are targets to review.
    useWorkoutOutcome.getState().clear()
  }
  return result
}
