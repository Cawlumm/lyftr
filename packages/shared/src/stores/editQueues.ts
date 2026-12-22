import { outboxVerdict } from '../client'
import type { StorageAdapter } from '../storage'
import type { SessionOwner } from '../types'
import { EditError } from '../utils/rowKeys'
import { uuidV4 } from '../utils/uuid'
import { isRecord } from './workoutSession'

// Changes to something already on the server (a program, a finished workout), shown at once and
// sent one at a time in the order made: one queue for each, of one account on one server.
//
// What an answer means is `outboxVerdict`, as for the outboxes: only a refusal of our own server,
// or a thing that is gone, drops a change, and a dropped change is always said. A change the server
// takes on its own is kept on the phone until answered. One that needs the whole document saved is
// never kept: it is sent now, or said to need signal.

const KEY = 'lyftr_edit_queue'
const VERSION = 1
const GONE = ['PROGRAM_NOT_FOUND', 'WORKOUT_NOT_FOUND']

export interface EditKind<D, C> {
  apply: (doc: D, change: C) => D
  send: (confirmed: D, change: C, parts: boolean) => Promise<D>
  /** Whether `next` changes what `refused` did, which answers the refusal. */
  same: (refused: C, next: C) => boolean
  /** Whether sending this saves the whole document. */
  whole: (change: C, parts: boolean) => boolean
  /** The server's copy now, rows keeping the names `held` has them by. */
  read?: (id: number, held: D) => Promise<D>
}

/** Why a change was not made: the server's answer, or one of our own. `unsure`: a whole save went
 *  and no answer came, so no more changes are taken until the document is read; then `checked`. */
export interface EditFailure {
  edit?: EditError['edit'] | 'unsure' | 'checked'
  response?: { status?: number; data?: unknown }
}

export interface EditState<D> {
  view: D
  /** The server's own copy, as last answered. */
  confirmed: D
  pending: number
  /** The server did not take the next one: all are kept, in order, until retry(). */
  waiting: boolean
  failure: EditFailure | null
  /** The phone would not store what waits: it is in memory only. */
  unsaved: boolean
  /** Moves with every change made and every answer. */
  version: number
}

export interface EditQueue<D, C> {
  state: () => EditState<D>
  push: (change: C) => void
  retry: () => void
  /** A fresh read. Changes still to be sent stay on top of it. `since` is the version the read left
   *  at: one that something has happened after is out of date and is left. */
  adopt: (doc: D, since?: number) => void
  dismiss: () => void
  /** Gives up what waits: the server's copy stands. */
  discard: () => void
  /** True when everything was sent or refused, false when it stands waiting. */
  settled: () => Promise<boolean>
  subscribe: (listener: () => void) => () => void
}

interface Item<C> { id: string; change: C; stored?: boolean }

interface Rec extends SessionOwner {
  kind: string
  id: number
  parts?: boolean
  doc: unknown
  changes: { id: string; change: unknown }[]
  failure?: EditFailure
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Entry = EditQueue<any, any> & {
  kind: string
  id: number
  owner: SessionOwner
  parts?: boolean
  remember: () => Promise<void>
}

const keyOf = (kind: string, id: number, o: SessionOwner) => `${kind}:${id}:${o.user_id}@${o.server_url}`
const isOwner = (a: SessionOwner | null, b: SessionOwner) => !!a && a.user_id === b.user_id && a.server_url === b.server_url

// One entry read back, or null: a bad one is left where it is and costs only itself.
function parseRec(v: unknown, kinds: Record<string, unknown>): Rec | null {
  if (!isRecord(v) || typeof v.kind !== 'string' || !kinds[v.kind] || typeof v.id !== 'number') return null
  if (typeof v.user_id !== 'number' || typeof v.server_url !== 'string' || !isRecord(v.doc) || !Array.isArray(v.changes)) return null
  const changes = v.changes.filter((c): c is Rec['changes'][number] => isRecord(c) && typeof c.id === 'string' && isRecord(c.change) && typeof c.change.t === 'string')
  return {
    kind: v.kind, id: v.id, user_id: v.user_id, server_url: v.server_url, doc: v.doc, changes,
    ...(typeof v.parts === 'boolean' ? { parts: v.parts } : {}),
    ...(isRecord(v.failure) ? { failure: v.failure as EditFailure } : {}),
  }
}

// A lock across the tabs of one browser; a phone has one run of the app, and needs none.
type Locks = { request: <T>(name: string, fn: () => Promise<T>) => Promise<T> }
const locked = <T>(name: string, fn: () => Promise<T>): Promise<T> => {
  const locks = (globalThis as { navigator?: { locks?: Locks } }).navigator?.locks
  return locks ? locks.request(name, fn) : fn()
}

export function createEditQueues(deps: {
  storage: StorageAdapter
  /** Who is signed in, and where; null for nobody. */
  owner: () => SessionOwner | null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  kinds: Record<string, EditKind<any, any>>
  /** Whether another run of the app can be sharing the storage (browser tabs). */
  tabs?: boolean
  /** What the server takes for a kind, asked when a queue kept from before does not say. */
  ask?: (kind: string) => Promise<boolean | undefined>
}) {
  const entries = new Map<string, Entry>()
  const listeners = new Set<() => void>()
  const notify = () => listeners.forEach((l) => l())
  let chain: Promise<unknown> = Promise.resolve()

  // A read that fails is an error: taken for "nothing kept" it would drop and overwrite what is. What
  // cannot be parsed, or is of another shape (none ever reached a phone), holds nothing.
  const read = async (): Promise<unknown[]> => {
    const raw = await deps.storage.get(KEY)
    try {
      const v = JSON.parse(raw ?? 'null')
      return isRecord(v) && v.version === VERSION && Array.isArray(v.queues) ? v.queues : []
    } catch {
      return []
    }
  }
  // Read what is there now, change, write, as the outboxes do: another tab's entries stay.
  const store = (change: (queues: unknown[]) => unknown[]): Promise<void> => {
    const run = chain.then(() => locked('lyftr-edit-store', async () => {
      const next = change(await read())
      if (next.length) await deps.storage.set(KEY, JSON.stringify({ version: VERSION, queues: next }))
      else await deps.storage.remove(KEY)
    }))
    chain = run.catch(() => undefined)
    return run
  }
  const is = (v: unknown, key: string) => {
    const rec = parseRec(v, deps.kinds)
    return !!rec && keyOf(rec.kind, rec.id, rec) === key
  }

  const make = (kind: string, id: number, owner: SessionOwner, doc: unknown, parts?: boolean, kept?: Rec): Entry => {
    const how = deps.kinds[kind]
    const key = keyOf(kind, id, owner)
    let confirmed = doc
    let items: Item<unknown>[] = (kept?.changes ?? []).map((c) => ({ ...c, stored: true }))
    let failure: EditFailure | null = kept?.failure ?? null
    let refused: unknown = null
    let waiting = items.length > 0
    let unsure = failure?.edit === 'unsure'
    let unsaved = false
    let version = 0
    let running: Promise<void> | null = null
    let snapshot: EditState<unknown> | null = null
    // Answered or given up here, and so to be taken out of storage.
    const done = new Set<string>()
    const own = new Set<() => void>()

    const emit = () => {
      snapshot = null
      own.forEach((l) => l())
      notify()
    }
    const keeps = (i: Item<unknown>) => !how.whole(i.change, entry.parts ?? true)

    // Puts this queue and storage in step, change by change id.
    const remember = async () => {
      if (entries.get(key) !== entry) return
      let gone: string[] = []
      let written: Item<unknown>[] = []
      try {
        await store((queues) => {
          const there = queues.map((q) => parseRec(q, deps.kinds)).find((r) => r && keyOf(r.kind, r.id, r) === key)?.changes ?? []
          gone = [...done]
          // What this run no longer stores (the server takes it only whole now) is not missing.
          items.forEach((i) => { if (!keeps(i)) i.stored = false })
          // Stored once and not there now: another tab has sent it. With no other tab, it is ours to keep.
          if (deps.tabs) items = items.filter((i) => !i.stored || there.some((c) => c.id === i.id))
          for (const c of there) if (!done.has(c.id) && !items.some((i) => i.id === c.id)) items.push({ ...c, stored: true })
          written = items.filter(keeps)
          const rest = queues.filter((q) => !is(q, key))
          if (!written.length && !failure) return rest
          const rec: Rec = {
            kind, id, ...owner, doc: confirmed, changes: written.map((i) => ({ id: i.id, change: i.change })),
            ...(entry.parts !== undefined ? { parts: entry.parts } : {}), ...(failure ? { failure } : {}),
          }
          return [...rest, rec]
        })
        written.forEach((i) => { i.stored = true })
        gone.forEach((i) => done.delete(i))
        if (unsaved) { unsaved = false; emit() }
      } catch {
        if (!unsaved) { unsaved = true; emit() }
      }
    }

    const drop = (item: Item<unknown>, why: EditFailure | null) => {
      done.add(item.id)
      items = items.filter((i) => i !== item)
      if (why) { failure = why; refused = item.change }
      version += 1
    }
    // What would save the whole document does not wait: the old value stands, and that is said.
    const giveUpWhole = () => items.filter((i) => !keeps(i)).forEach((i) => drop(i, { edit: 'signal' }))

    const checked = (next: unknown) => {
      confirmed = next
      unsure = false
      failure = { edit: 'checked' }
      version += 1
    }

    const drain = async () => {
      await remember()
      if (unsure) {
        try {
          if (how.read) checked(await how.read(id, confirmed))
          else unsure = false
        } catch {
          waiting = items.length > 0
          return
        }
        emit()
      }
      while (items.length && !waiting) {
        const item = items[0]
        if (entry.parts === undefined) entry.parts = await deps.ask?.(kind)
        // Nothing is decided while the server has not said what it takes, or for someone else.
        if (entry.parts === undefined || !isOwner(deps.owner(), owner)) {
          waiting = true
          // What cannot be kept does not wait for the answer either.
          if (entry.parts === undefined) giveUpWhole()
          break
        }
        try {
          confirmed = await how.send(confirmed, item.change, entry.parts)
          drop(item, null)
        } catch (err) {
          const e = err as { response?: { status?: number; data?: { code?: string } } }
          const verdict = !isOwner(deps.owner(), owner) ? 'auth' : err instanceof EditError ? 'rejected' : outboxVerdict(err)
          // Discarded while it was out: whatever became of it is of no more account.
          if (!items.includes(item)) continue
          const status = e.response?.status
          // A whole save that left and was never answered may have been made.
          if (!keeps(item) && (err as { saving?: boolean }).saving && (!status || status >= 500 || status === 408)) {
            items.filter((i) => !keeps(i)).forEach((i) => drop(i, null))
            unsure = true
            failure = { edit: 'unsure' }
            waiting = items.length > 0
            break
          }
          if (verdict === 'gone' || (verdict === 'rejected' && GONE.includes(e.response?.data?.code ?? ''))) {
            // The whole thing is deleted: nothing of it can be sent, and that is said once.
            items.forEach((i) => done.add(i.id))
            items = []
            failure = { edit: 'deleted' }
            version += 1
          } else if (verdict === 'rejected') {
            drop(item, err instanceof EditError ? { edit: err.edit } : { response: { status: e.response?.status, data: e.response?.data } })
          } else {
            giveUpWhole()
            waiting = items.length > 0
            break
          }
        }
        emit()
        await remember()
      }
      await remember()
      emit()
    }
    const go = () => {
      running ??= locked('lyftr-edit-flush', drain).catch(() => { waiting = true }).finally(() => {
        running = null
        if (items.length && !waiting) go()
        else emit()
      })
    }

    const state = (): EditState<unknown> => {
      if (snapshot) return snapshot
      let view = confirmed
      for (const i of items) {
        // One this version cannot draw is still sent; it just shows when answered.
        try { view = how.apply(view, i.change) } catch { /* left out */ }
      }
      return (snapshot = { view, confirmed, pending: items.length, waiting, failure, unsaved, version })
    }

    const entry: Entry = {
      kind, id, owner,
      parts: parts ?? kept?.parts,
      remember,
      state,
      push: (change) => {
        // Not until the last one is known of: it may be the same change again.
        if (unsure) { go(); return }
        const item = { id: uuidV4(), change }
        if (refused !== null && how.same(refused, change)) { failure = null; refused = null }
        version += 1
        items.push(item)
        // Worth a try now; what cannot wait is said at once if there is still no signal.
        waiting = false
        emit()
        // Kept before it is sent: the app may not live to hear the answer.
        void remember()
        go()
      },
      retry: () => {
        if (!waiting && !unsure) return
        waiting = false
        emit()
        go()
      },
      adopt: (next, since) => {
        // An answer on its way would write over it.
        if (running || (since !== undefined && since !== version)) return
        if (unsure) { checked(next); void remember() } else confirmed = next
        emit()
      },
      dismiss: () => {
        if (unsure) return
        failure = null
        refused = null
        emit()
        void remember()
      },
      discard: () => {
        items.forEach((i) => done.add(i.id))
        items = []
        waiting = false
        if (!unsure) failure = null
        version += 1
        emit()
        void remember()
      },
      settled: async () => {
        while (running) await running
        return !items.length
      },
      subscribe: (listener) => {
        own.add(listener)
        return () => { own.delete(listener) }
      },
    }
    entries.set(key, entry)
    return entry
  }

  // Takes up what storage holds that this run does not: at start, and before a flush.
  const load = async () => {
    for (const v of await read()) {
      const rec = parseRec(v, deps.kinds)
      if (!rec || entries.has(keyOf(rec.kind, rec.id, rec))) continue
      make(rec.kind, rec.id, { user_id: rec.user_id, server_url: rec.server_url }, rec.doc, undefined, rec)
    }
    notify()
  }
  const hydrated = load().catch(() => undefined)

  const mine = () => {
    const me = deps.owner()
    return [...entries.values()].filter((e) => isOwner(me, e.owner))
  }
  const forget = async (which: (kind: string, id: number, o: SessionOwner) => boolean) => {
    for (const [key, e] of entries) if (which(e.kind, e.id, e.owner)) entries.delete(key)
    notify()
    await store((queues) => queues.filter((q) => {
      const rec = parseRec(q, deps.kinds)
      return !rec || !which(rec.kind, rec.id, rec)
    })).catch(() => undefined)
  }
  let counted: { kind: string; id: number; name: string; failure: EditFailure }[] = []

  return {
    hydrated,
    /** The queue of one thing of the account signed in, if there is one. */
    get<D, C>(kind: string, id: number): EditQueue<D, C> | null {
      const me = deps.owner()
      return (me && (entries.get(keyOf(kind, id, me)) as EditQueue<D, C> | undefined)) || null
    },
    /** That queue, made around `doc` when there is none; null for nobody signed in. */
    open<D, C>(kind: string, id: number, doc: D, parts?: boolean): EditQueue<D, C> | null {
      const me = deps.owner()
      if (!me) return null
      const entry = entries.get(keyOf(kind, id, me)) ?? make(kind, id, me, doc, parts)
      notify()
      return entry as EditQueue<D, C>
    },
    /** What the server takes, once it has said. */
    setParts(kind: string, id: number, parts: boolean) {
      const me = deps.owner()
      const entry = me && entries.get(keyOf(kind, id, me))
      if (!entry || entry.parts === parts) return
      entry.parts = parts
      entry.retry()
    },
    /** The thing is deleted: so are its changes, for every server and account that held them here. */
    remove(kind: string, id: number) {
      const me = deps.owner()
      return me ? forget((k, i, o) => k === kind && i === id && isOwner(me, o)) : Promise.resolve()
    },
    removeForUser: (userId: number) => forget((_k, _i, o) => o.user_id === userId),
    /** How many changes of the account signed in are still to be sent. */
    pending: () => mine().reduce((n, e) => n + e.state().pending, 0),
    /** What was not saved and has not been seen; the same list until it changes. */
    refused() {
      const next = mine().flatMap((e) => {
        const s = e.state()
        return s.failure ? [{ kind: e.kind, id: e.id, name: String((s.confirmed as { name?: unknown }).name ?? ''), failure: s.failure }] : []
      })
      if (next.length !== counted.length || next.some((n, i) => n.id !== counted[i].id || n.kind !== counted[i].kind || n.name !== counted[i].name || n.failure !== counted[i].failure)) counted = next
      return counted
    },
    /** Tries what waits, one thing after another; true when nothing is left waiting. */
    async flush() {
      await hydrated
      await load().catch(() => undefined)
      let left = 0
      for (const e of mine()) {
        e.retry()
        await e.settled()
        left += e.state().pending
      }
      return left === 0
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    /** Forgets everything, on the phone too (tests). */
    clear() {
      entries.clear()
      notify()
      chain = chain.then(() => deps.storage.remove(KEY)).catch(() => undefined)
    },
  }
}

export type EditQueues = ReturnType<typeof createEditQueues>
