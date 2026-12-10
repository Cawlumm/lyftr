import { create } from 'zustand'
import * as types from '../types'
import { StorageAdapter } from '../storage'
import { outboxVerdict, type ServerInfo } from '../client'
import { idempotentWorkouts } from '../hooks/useServerInfo'
import { isActiveSession, isRecord } from './workoutSession'

// A finished workout waits here until the server has it. Only `workout.create` is queued.
export const WORKOUT_OUTBOX_KEY = 'lyftr_workout_outbox'

export type FlushStop = 'retry' | 'auth' | 'unreachable' | 'signed-out'
export interface FlushResult { sent: number; rejected: number; stopped: FlushStop | null }

export type AttemptResult =
  | { outcome: 'sent'; workout: any }
  | { outcome: 'retry' | 'auth' | 'rejected' | 'gone'; error: any }

export interface WorkoutOutboxDeps {
  // POST /workouts with the frozen body (workoutAPI.create). Never signs anyone out: the
  // client does that on its own when a refresh is revoked.
  send: (payload: Record<string, any>) => Promise<any>
  // Reachability + capability without auth (testServerConnection bound to a server).
  probe: (serverUrl: string) => Promise<{ ok: true; info: ServerInfo } | { ok: false }>
  // Who is signed in and which server the app points at right now.
  identity: () => { userId: number | null; serverUrl: string }
}

// One unreadable entry costs only itself, like parseSession for a session: valid JSON of
// the wrong shape must not take the screen, or the other workouts, down with it.
const parseEntry = (val: unknown): types.OutboxEntry | null => {
  if (!isRecord(val)) return null
  if (val.kind !== 'workout.create') return null
  if (typeof val.client_id !== 'string' || !val.client_id) return null
  if (typeof val.user_id !== 'number' || typeof val.server_url !== 'string') return null
  if (!isRecord(val.payload) || !isActiveSession(val.session)) return null
  if (typeof val.queued_at !== 'string') return null
  const attempts = typeof val.attempts === 'number' && Number.isInteger(val.attempts) && val.attempts >= 0 ? val.attempts : 0
  return {
    kind: 'workout.create',
    client_id: val.client_id,
    user_id: val.user_id,
    server_url: val.server_url,
    payload: val.payload,
    session: val.session,
    queued_at: val.queued_at,
    attempts,
    state: val.state === 'rejected' ? 'rejected' : 'pending',
    ...(typeof val.last_error === 'string' && { last_error: val.last_error }),
  }
}

const parseEntries = (raw: string | null): { entries: types.OutboxEntry[]; dropped: boolean } => {
  if (!raw) return { entries: [], dropped: false }
  let val: unknown
  try {
    val = JSON.parse(raw)
  } catch {
    return { entries: [], dropped: true }
  }
  if (!Array.isArray(val)) return { entries: [], dropped: true }
  const seen = new Set<string>()
  const entries: types.OutboxEntry[] = []
  for (const item of val) {
    const e = parseEntry(item)
    if (e && !seen.has(e.client_id)) {
      seen.add(e.client_id)
      entries.push(e)
    }
  }
  return { entries, dropped: entries.length !== val.length }
}

const startedAt = (e: types.OutboxEntry) => {
  const t = Date.parse(String(e.payload.started_at ?? e.session.started_at ?? e.queued_at))
  return Number.isNaN(t) ? 0 : t
}

const reasonOf = (err: any): string => {
  const serverError = err?.response?.data?.error
  if (typeof serverError === 'string') return serverError
  const status = err?.response?.status
  return typeof status === 'number' ? `HTTP ${status}` : String(err?.message ?? 'no answer')
}

// Wait between automatic retries while the app is in front: 15s, 30s, 60s, 2m, then 5m,
// each spread by up to 20% so a restarted server is not met by every phone at once.
export const outboxBackoffMs = (failures: number, random: () => number = Math.random): number => {
  const base = Math.min(300_000, 15_000 * 2 ** Math.max(0, failures))
  return Math.round(base * (0.8 + 0.4 * random()))
}

export interface WorkoutOutboxStore {
  entries: types.OutboxEntry[]
  isHydrated: boolean
  hydrate: () => Promise<void>
  // Resolves only after the entry is in storage; rejects (and changes nothing) if the write fails.
  enqueue: (entry: types.OutboxEntry) => Promise<void>
  remove: (clientId: string) => Promise<void>
  removeForUser: (userId: number) => Promise<void>
  // One send of one entry. The result is recorded here (sent removes, a refusal marks the
  // entry, silence or 401 leaves it pending); the caller decides what to show. A second call
  // for an entry already in flight shares that request instead of sending twice.
  attempt: (clientId: string) => Promise<AttemptResult>
  // `manual` is the person pressing Upload now: it also sends an entry an old server already
  // had its one automatic try at.
  flush: (opts?: { manual?: boolean }) => Promise<FlushResult>
}

// Factory — bind to a platform storage adapter, like createWorkoutSession.
export function createWorkoutOutbox(storage: StorageAdapter, deps: WorkoutOutboxDeps) {
  // Every change is read -> change -> write against what storage holds NOW, keyed on
  // client_id, never a write of this tab's memory: a second tab's removal is not undone.
  // The chain keeps this tab's own changes from interleaving between the read and the write.
  let chain: Promise<unknown> = Promise.resolve()

  return create<WorkoutOutboxStore>((set, get) => {
    // `readOnly` (hydrate) writes only to drop unreadable entries.
    const mutate = (change: (entries: types.OutboxEntry[]) => types.OutboxEntry[], readOnly = false): Promise<void> => {
      const run = chain.then(async () => {
        const { entries, dropped } = parseEntries(await storage.get(WORKOUT_OUTBOX_KEY))
        const next = change(entries)
        if (readOnly && !dropped) { /* nothing to clean */ }
        else if (next.length) await storage.set(WORKOUT_OUTBOX_KEY, JSON.stringify(next))
        else await storage.remove(WORKOUT_OUTBOX_KEY)
        set({ entries: next })
      })
      chain = run.catch(() => undefined)
      return run
    }

    const patch = (clientId: string, changes: Partial<types.OutboxEntry>) =>
      mutate(all => all.map(e => (e.client_id === clientId ? { ...e, ...changes } : e)))

    const inflight = new Map<string, Promise<AttemptResult>>()
    let flushing: Promise<FlushResult> | null = null

    const send = async (clientId: string): Promise<AttemptResult> => {
      // Counted before the request leaves: an app killed mid-send must not look unsent to an
      // old server, which would store the same workout twice on its next automatic try.
      let entry: types.OutboxEntry | undefined
      try {
        await mutate(all => all.map(e => {
          if (e.client_id !== clientId) return e
          // Who is signed in and which server is current can change between a flush's check and
          // this send (sign-out, server switch); the entry only ever goes to its own account and server.
          const { userId, serverUrl } = deps.identity()
          if (userId !== e.user_id || serverUrl !== e.server_url) return e
          entry = { ...e, attempts: e.attempts + 1 }
          return entry
        }))
      } catch (error) {
        return { outcome: 'retry', error }
      }
      if (!entry) return { outcome: 'retry', error: new Error('not in the outbox, or not for this account and server') }
      try {
        const workout = await deps.send(entry.payload)
        // A 200 that is not our workout (a captive portal's page, an empty body) is not an upload.
        if (!isRecord(workout) || typeof workout.id !== 'number') return { outcome: 'retry', error: new Error('unexpected reply') }
        await get().remove(clientId).catch(() => undefined)
        return { outcome: 'sent', workout }
      } catch (error) {
        const outcome = outboxVerdict(error)
        // Deleted on the server after a save whose answer we lost: keeping it would offer to
        // upload, and so bring back, a workout the person already deleted.
        if (outcome === 'gone') {
          await get().remove(clientId).catch(() => undefined)
          return { outcome, error }
        }
        const last_error = reasonOf(error)
        await patch(clientId, outcome === 'rejected' ? { state: 'rejected', last_error } : { last_error }).catch(() => undefined)
        return { outcome, error }
      }
    }

    return {
      entries: [],
      isHydrated: false,

      // Through the same chain as every change, so the read and the cleanup rewrite cannot
      // overwrite an enqueue or remove that lands meanwhile.
      hydrate: async () => {
        await mutate(all => all, true)
        set({ isHydrated: true })
      },

      enqueue: (entry) =>
        // A second Finish tap re-enqueues the same id: the tries already spent stay spent, so an
        // old server is not earned another automatic send.
        mutate(all => {
          const prior = all.find(e => e.client_id === entry.client_id)
          const next = prior ? { ...entry, attempts: Math.max(prior.attempts, entry.attempts) } : entry
          return [...all.filter(e => e.client_id !== entry.client_id), next]
        }),

      remove: (clientId) => mutate(all => all.filter(e => e.client_id !== clientId)),

      removeForUser: (userId) => mutate(all => all.filter(e => e.user_id !== userId)),

      attempt: (clientId) => {
        const running = inflight.get(clientId)
        if (running) return running
        const p = send(clientId).finally(() => inflight.delete(clientId))
        inflight.set(clientId, p)
        return p
      },

      // Not single-flight across web tabs: two tabs may send the same entry, and an idempotent
      // server collapses them (an old one is held to one automatic send by the attempts count).
      flush: (opts) => {
        flushing ??= (async (): Promise<FlushResult> => {
          const result: FlushResult = { sent: 0, rejected: 0, stopped: null }
          const { userId, serverUrl } = deps.identity()
          if (userId == null) return { ...result, stopped: 'signed-out' }
          const mine = (e: types.OutboxEntry) =>
            e.state === 'pending' && e.user_id === userId && e.server_url === serverUrl
          // Fresh from storage: another tab may have uploaded or removed some already.
          await get().hydrate()
          if (!get().entries.some(mine)) return result
          const probe = await deps.probe(serverUrl)
          if (!probe.ok) return { ...result, stopped: 'unreachable' }
          const idempotent = idempotentWorkouts(probe.info)
          const queue = get().entries.filter(mine).sort((a, b) => startedAt(a) - startedAt(b))
          for (const queued of queue) {
            const current = get().entries.find(e => e.client_id === queued.client_id)
            if (!current || !mine(current)) continue
            if (!idempotent && current.attempts > 0 && !opts?.manual) continue
            const r = await get().attempt(current.client_id)
            if (r.outcome === 'sent') result.sent += 1
            else if (r.outcome === 'rejected') result.rejected += 1
            else if (r.outcome === 'gone') continue
            else return { ...result, stopped: r.outcome }
          }
          return result
        })().finally(() => { flushing = null })
        return flushing
      },
    }
  })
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
