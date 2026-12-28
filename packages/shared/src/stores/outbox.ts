import { create } from 'zustand'
import * as types from '../types'
import { StorageAdapter } from '../storage'
import { outboxVerdict, type ServerInfo } from '../client'
import { isRecord } from './workoutSession'

// The generic queue behind both the workout outbox and the log (weight, food) outbox: one
// storage key per queue, one descriptor per kind of entry it may hold.

export type FlushStop = 'retry' | 'auth' | 'lapsed' | 'unreachable' | 'signed-out'
export interface FlushResult { sent: number; rejected: number; stopped: FlushStop | null }

export type AttemptResult<R = any> =
  | { outcome: 'sent'; result: R }
  | { outcome: 'retry' | 'auth' | 'lapsed' | 'rejected' | 'gone'; error: any }

export interface OutboxDeps<E extends types.OutboxEntryBase = types.OutboxEntryBase> {
  // Sends one entry's frozen payload. Never signs anyone out: the client does that on its
  // own when a refresh is revoked.
  send: (entry: E) => Promise<any>
  // Reachability + capability without auth (testServerConnection bound to a server).
  probe: (serverUrl: string) => Promise<{ ok: true; info: ServerInfo } | { ok: false }>
  // Who is signed in and which server the app points at right now.
  identity: () => { userId: number | null; serverUrl: string }
}

export interface OutboxKind<E extends types.OutboxEntryBase> {
  kind: E['kind']
  // The fields this kind holds beyond the common ones, or null when they are unreadable.
  extra: (val: Record<string, unknown>, payload: Record<string, any>) => Partial<E> | null
  // The moment the entry happened: the queue uploads oldest first.
  at: (e: E) => number
  // Whether a replay of this entry is safe on this server.
  idempotent: (info: ServerInfo) => boolean
  // A newer entry that makes an older pending one pointless (one weigh-in per day).
  supersedes?: (next: E, prior: E) => boolean
}

export interface OutboxOptions<E extends types.OutboxEntryBase> {
  key: string
  kinds: OutboxKind<E>[]
  // Extra fields merged into a `sent` result (the workout queue keeps its `workout` alias).
  sentAlias?: (result: any) => Record<string, any>
}

export interface OutboxStore<E extends types.OutboxEntryBase> {
  /** The server's id for an entry sent since the app started: what an Undo that comes after the
   *  upload has to delete. */
  landed: (clientId: string) => number | undefined
  entries: E[]
  isHydrated: boolean
  hydrate: () => Promise<void>
  // Resolves only after the entry is in storage; rejects (and changes nothing) if the write fails.
  enqueue: (entry: E) => Promise<void>
  remove: (clientId: string) => Promise<void>
  /** Drops what belongs to one account on one server: ids repeat from server to server. */
  removeForUser: (owner: types.SessionOwner) => Promise<void>
  // One send of one entry. The result is recorded here (sent removes, a refusal marks the
  // entry, silence or 401 leaves it pending); the caller decides what to show. A second call
  // for an entry already in flight shares that request instead of sending twice.
  attempt: (clientId: string) => Promise<AttemptResult>
  // `manual` is the person pressing Upload now: it also sends an entry an old server already
  // had its one automatic try at.
  flush: (opts?: { manual?: boolean }) => Promise<FlushResult>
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

export function createOutbox<E extends types.OutboxEntryBase>(
  storage: StorageAdapter,
  deps: OutboxDeps<E>,
  options: OutboxOptions<E>,
) {
  const { key, kinds, sentAlias } = options
  const kindOf = (e: E) => kinds.find(k => k.kind === e.kind)

  // One unreadable entry costs only itself, like parseSession for a session: valid JSON of
  // the wrong shape must not take the screen, or the other entries, down with it. An entry of
  // a kind this queue does not hold is unreadable here; the other queue's key is never touched.
  const parseEntry = (val: unknown): E | null => {
    if (!isRecord(val)) return null
    const descriptor = kinds.find(k => k.kind === val.kind)
    if (!descriptor) return null
    if (typeof val.client_id !== 'string' || !val.client_id) return null
    if (typeof val.user_id !== 'number' || typeof val.server_url !== 'string') return null
    if (!isRecord(val.payload)) return null
    const extra = descriptor.extra(val, val.payload)
    if (!extra) return null
    if (typeof val.queued_at !== 'string') return null
    const attempts = typeof val.attempts === 'number' && Number.isInteger(val.attempts) && val.attempts >= 0 ? val.attempts : 0
    return {
      kind: descriptor.kind,
      client_id: val.client_id,
      user_id: val.user_id,
      server_url: val.server_url,
      payload: val.payload,
      ...extra,
      queued_at: val.queued_at,
      attempts,
      state: val.state === 'rejected' ? 'rejected' : 'pending',
      ...(typeof val.last_error === 'string' && { last_error: val.last_error }),
    } as E
  }

  const parseEntries = (raw: string | null): { entries: E[]; dropped: boolean } => {
    if (!raw) return { entries: [], dropped: false }
    let val: unknown
    try {
      val = JSON.parse(raw)
    } catch {
      return { entries: [], dropped: true }
    }
    if (!Array.isArray(val)) return { entries: [], dropped: true }
    const seen = new Set<string>()
    const entries: E[] = []
    for (const item of val) {
      const e = parseEntry(item)
      if (e && !seen.has(e.client_id)) {
        seen.add(e.client_id)
        entries.push(e)
      }
    }
    return { entries, dropped: entries.length !== val.length }
  }

  const at = (e: E) => {
    const t = kindOf(e)?.at(e) ?? 0
    return Number.isNaN(t) ? 0 : t
  }

  // Every change is read -> change -> write against what storage holds NOW, keyed on
  // client_id, never a write of this tab's memory: a second tab's removal is not undone.
  // The chain keeps this tab's own changes from interleaving between the read and the write.
  let chain: Promise<unknown> = Promise.resolve()

  return create<OutboxStore<E>>((set, get) => {
    // `readOnly` (hydrate) writes only to drop unreadable entries.
    const mutate = (change: (entries: E[]) => E[], readOnly = false): Promise<void> => {
      const run = chain.then(async () => {
        const { entries, dropped } = parseEntries(await storage.get(key))
        const next = change(entries)
        if (readOnly && !dropped) { /* nothing to clean */ }
        else if (next.length) await storage.set(key, JSON.stringify(next))
        else await storage.remove(key)
        set({ entries: next })
      })
      chain = run.catch(() => undefined)
      return run
    }

    const patch = (clientId: string, changes: Partial<E>) =>
      mutate(all => all.map(e => (e.client_id === clientId ? { ...e, ...changes } : e)))

    const inflight = new Map<string, Promise<AttemptResult>>()
    const ids = new Map<string, number>()
    let flushing: Promise<FlushResult> | null = null

    const send = async (clientId: string): Promise<AttemptResult> => {
      // Counted before the request leaves: an app killed mid-send must not look unsent to an
      // old server, which would store the same entry twice on its next automatic try.
      let entry: E | undefined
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
        const result = await deps.send(entry)
        // A 200 that is not our row (a captive portal's page, an empty body) is not an upload.
        if (!isRecord(result) || typeof result.id !== 'number') return { outcome: 'retry', error: new Error('unexpected reply') }
        ids.set(clientId, result.id)
        await get().remove(clientId).catch(() => undefined)
        return { outcome: 'sent', result, ...sentAlias?.(result) }
      } catch (error) {
        const outcome = outboxVerdict(error)
        // Deleted on the server after a save whose answer we lost: keeping it would offer to
        // upload, and so bring back, an entry the person already deleted.
        if (outcome === 'gone') {
          await get().remove(clientId).catch(() => undefined)
          return { outcome, error }
        }
        const last_error = reasonOf(error)
        await patch(clientId, (outcome === 'rejected' ? { state: 'rejected', last_error } : { last_error }) as Partial<E>).catch(() => undefined)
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
        // A second tap re-enqueues the same id: the tries already spent stay spent, so an
        // old server is not earned another automatic send.
        mutate(all => {
          const prior = all.find(e => e.client_id === entry.client_id)
          const next = prior ? { ...entry, attempts: Math.max(prior.attempts, entry.attempts) } : entry
          // An older weigh-in already in flight can still land after the newer one: the
          // documented "last upload wins" limit, not prevented here.
          const supersedes = kindOf(entry)?.supersedes
          return [
            ...all.filter(e => e.client_id !== entry.client_id
              && !(supersedes && e.state === 'pending' && e.user_id === entry.user_id
                && e.server_url === entry.server_url && e.kind === entry.kind && supersedes(entry, e))),
            next,
          ]
        }),

      landed: (clientId) => ids.get(clientId),

      remove: (clientId) => mutate(all => all.filter(e => e.client_id !== clientId)),

      removeForUser: (owner) => mutate(all => all.filter(e => e.user_id !== owner.user_id || e.server_url !== owner.server_url)),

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
          const mine = (e: E) =>
            e.state === 'pending' && e.user_id === userId && e.server_url === serverUrl
          // Fresh from storage: another tab may have uploaded or removed some already.
          await get().hydrate()
          if (!get().entries.some(mine)) return result
          const probe = await deps.probe(serverUrl)
          if (!probe.ok) return { ...result, stopped: 'unreachable' }
          const queue = get().entries.filter(mine).sort((a, b) => at(a) - at(b))
          for (const queued of queue) {
            const current = get().entries.find(e => e.client_id === queued.client_id)
            if (!current || !mine(current)) continue
            const idempotent = kindOf(current)?.idempotent(probe.info) ?? false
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
