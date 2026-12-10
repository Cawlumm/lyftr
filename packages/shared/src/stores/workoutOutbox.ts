import type { StoreApi, UseBoundStore } from 'zustand'
import * as types from '../types'
import { StorageAdapter } from '../storage'
import { idempotentWorkouts } from '../hooks/useServerInfo'
import { createOutbox, type OutboxDeps, type OutboxKind, type OutboxStore, type AttemptResult as GenericAttemptResult } from './outbox'
import { isActiveSession } from './workoutSession'

export { outboxBackoffMs } from './outbox'
export type { FlushStop, FlushResult } from './outbox'

// A finished workout waits here until the server has it. Only `workout.create` is queued.
export const WORKOUT_OUTBOX_KEY = 'lyftr_workout_outbox'

export type AttemptResult =
  | { outcome: 'sent'; workout: any }
  | Exclude<GenericAttemptResult, { outcome: 'sent' }>

export interface WorkoutOutboxDeps extends Omit<OutboxDeps<types.OutboxEntry>, 'send'> {
  // POST /workouts with the frozen body (workoutAPI.create). Never signs anyone out: the
  // client does that on its own when a refresh is revoked.
  send: (payload: Record<string, any>) => Promise<any>
}

export type WorkoutOutboxStore = Omit<OutboxStore<types.OutboxEntry>, 'attempt'> & {
  attempt: (clientId: string) => Promise<AttemptResult>
}

const startedAt = (e: types.OutboxEntry) =>
  Date.parse(String(e.payload.started_at ?? e.session.started_at ?? e.queued_at))

const workoutKind: OutboxKind<types.OutboxEntry> = {
  kind: 'workout.create',
  extra: (val) => (isActiveSession(val.session) ? { session: val.session } : null),
  at: startedAt,
  idempotent: idempotentWorkouts,
}

// Factory — bind to a platform storage adapter, like createWorkoutSession.
export function createWorkoutOutbox(storage: StorageAdapter, deps: WorkoutOutboxDeps) {
  return createOutbox<types.OutboxEntry>(
    storage,
    { ...deps, send: (entry) => deps.send(entry.payload) },
    { key: WORKOUT_OUTBOX_KEY, kinds: [workoutKind], sentAlias: (workout) => ({ workout }) },
  ) as unknown as UseBoundStore<StoreApi<WorkoutOutboxStore>>
}

// A session still running whose id is already in the outbox was finished and queued, then the
// app died before the session was cleared: showing it again would let it be finished twice.
export function reconcileSessionWithOutbox(
  sessionStore: { getState: () => { session: types.ActiveSession | null; cancelSession: () => void } },
  outboxStore: { getState: () => { entries: types.OutboxEntry[] } },
): boolean {
  const { session, cancelSession } = sessionStore.getState()
  const id = session?.client_id
  if (!id || !outboxStore.getState().entries.some(e => e.client_id === id)) return false
  cancelSession()
  return true
}
