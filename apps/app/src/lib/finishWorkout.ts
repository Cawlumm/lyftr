import type { ActiveSession, AttemptResult, OutboxEntry } from '@lyftr/shared'
import { useAuthStore, useServerStore, useWorkoutOutbox, useWorkoutSession } from './lyftr'
import { useWorkoutOutcome, type WorkoutOutcome } from './workoutOutcome'

// How long Finish waits for the server before it keeps the workout on the phone and moves on.
// The request is not aborted at that point: it carries on and its result feeds the outbox.
export const FINISH_WAIT_MS = 4000

export type FinishResult = 'saved' | 'queued'

export interface FinishDeps {
  session: () => { session: ActiveSession | null; buildPayload: () => Record<string, any> | null; cancelSession: () => void }
  outbox: {
    enqueue: (entry: OutboxEntry) => Promise<void>
    attempt: (clientId: string) => Promise<AttemptResult>
    remove: (clientId: string) => Promise<void>
  }
  identity: () => { userId: number | null; serverUrl: string }
  setOutcome: (o: WorkoutOutcome) => void
  now?: () => Date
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
  const payload = buildPayload()
  const { userId, serverUrl } = deps.identity()
  if (!session || !payload || userId == null) throw new Error('nothing to finish')
  const clientId = String(payload.client_id ?? session.client_id ?? '')
  if (!clientId) throw new Error('workout has no client_id')

  await deps.outbox.enqueue({
    kind: 'workout.create',
    client_id: clientId,
    user_id: userId,
    server_url: serverUrl,
    payload,
    session,
    queued_at: (deps.now?.() ?? new Date()).toISOString(),
    attempts: 0,
    state: 'pending',
  })

  const attempt = deps.outbox.attempt(clientId)
  let timer: ReturnType<typeof setTimeout> | undefined
  const waited = new Promise<'late'>((resolve) => { timer = setTimeout(() => resolve('late'), deps.waitMs ?? FINISH_WAIT_MS) })
  const result = await Promise.race([attempt, waited]).finally(() => clearTimeout(timer))

  if (result !== 'late' && result.outcome === 'sent') {
    deps.setOutcome({ kind: 'saved', workoutId: result.workout.id, progression: result.workout.progression })
    cancelSession()
    return 'saved'
  }
  // 'gone': this session's workout was saved before and deleted since (the app died between the
  // save and clearing the session). Saying so beats a "saved on this phone" that saves nothing.
  if (result !== 'late' && (result.outcome === 'rejected' || result.outcome === 'gone')) {
    await deps.outbox.remove(clientId)
    throw result.error
  }
  deps.setOutcome({ kind: 'queued', clientId })
  cancelSession()
  return 'queued'
}

export const finishWorkout = () => runFinish({
  session: () => useWorkoutSession.getState(),
  outbox: useWorkoutOutbox.getState(),
  identity: () => ({ userId: useAuthStore.getState().user?.id ?? null, serverUrl: useServerStore.getState().serverUrl }),
  setOutcome: useWorkoutOutcome.getState().setOutcome,
})
