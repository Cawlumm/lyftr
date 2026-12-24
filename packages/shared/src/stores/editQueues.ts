import { outboxVerdict } from '../client'
import type { StorageAdapter } from '../storage'
import type { SessionOwner } from '../types'
import { EditError, joinFields } from '../utils/edits'
import { uuidV4 } from '../utils/uuid'
import { isRecord } from './workoutSession'

// Field changes to something already on the server (a program, a finished workout): this field of
// this server id is now this. Shown at once, sent one at a time in the order made, and kept on the
// phone until answered, one queue for each, of one account on one server. Nothing else waits here:
// what adds, copies, removes or reorders needs signal (utils/editNow.ts) and is never kept.
//
// What an answer means is `outboxVerdict`, as for the outboxes: only a refusal of our own server,
// or a thing that is gone, drops a change, and a dropped change is always said.

const KEY = 'lyftr_edit_queue'
const VERSION = 2
const GONE = ['PROGRAM_NOT_FOUND', 'WORKOUT_NOT_FOUND']

export interface EditKind<D, F> {
  apply: (doc: D, field: F) => D
  /** `more`: the ones waiting behind it that go out in the same request (`together`). */
  send: (confirmed: D, field: F, more: F[]) => Promise<D>
  together?: (first: F, next: F) => boolean
}

/** A field change: what it is about, and the value. */
type Field = { t: string; patch: object }

/** Why a change was not made: the server's answer, or one of our own. `unsure` and `checked`: an
 *  action that got no answer, before and after the document was read again. */
export interface EditFailure {
  edit?: EditError['edit'] | 'unsure' | 'checked' | 'skipped'
  /** A change asked for while unsure, and not made. */
  more?: boolean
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
  /** A change that needed signal got no answer: nothing more until the document is read. */
  unsure: boolean
  /** Moves with every change made, every answer and every read taken. */
  version: number
}

export interface EditQueue<D, F extends Field> {
  state: () => EditState<D>
  push: (field: F) => void
  retry: () => void
  /** A fresh read. Changes still to be sent stay on top of it. `since` is the version the read left
   *  at: one that something has happened after is out of date and is left. */
  adopt: (doc: D, since?: number) => void
  /** How a change that needed signal ended; kept until seen, so it outlives the page. */
  say: (failure: EditFailure | null) => void
  dismiss: () => void
  /** Gives up what waits: the server's copy stands. */
  discard: () => void
  /** True when everything was sent or refused, false when it stands waiting. */
  settled: () => Promise<boolean>
  subscribe: (listener: () => void) => () => void
}

interface Item<F> { id: string; change: F; stored?: boolean }

interface Rec extends SessionOwner {
  kind: string
  id: number
  doc: unknown
  changes: { id: string; change: unknown }[]
  failure?: EditFailure
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Entry = EditQueue<any, any> & { kind: string; id: number; owner: SessionOwner }

const keyOf = (kind: string, id: number, o: SessionOwner) => `${kind}:${id}:${o.user_id}@${o.server_url}`
const isOwner = (a: SessionOwner | null, b: SessionOwner) => !!a && a.user_id === b.user_id && a.server_url === b.server_url

// One entry read back, or null: a bad one is left where it is and costs only itself.
function parseRec(v: unknown, kinds: Record<string, unknown>): Rec | null {
  if (!isRecord(v) || typeof v.kind !== 'string' || !kinds[v.kind] || typeof v.id !== 'number') return null
  if (typeof v.user_id !== 'number' || typeof v.server_url !== 'string' || !isRecord(v.doc) || !Array.isArray(v.changes)) return null
  const changes = v.changes.filter((c): c is Rec['changes'][number] => isRecord(c) && typeof c.id === 'string' && isRecord(c.change) && typeof c.change.t === 'string')
  return {
    kind: v.kind, id: v.id, user_id: v.user_id, server_url: v.server_url, doc: v.doc, changes,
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

  const make = (kind: string, id: number, owner: SessionOwner, doc: unknown, kept?: Rec): Entry => {
    const how = deps.kinds[kind]
    const key = keyOf(kind, id, owner)
    let confirmed = doc
    let items: Item<Field>[] = ((kept?.changes ?? []) as Item<Field>[]).map((c) => ({ ...c, stored: true }))
    let failure: EditFailure | null = kept?.failure ?? null
    let waiting = items.length > 0
    // How many at the head are out.
    let sending = 0
    let refused: Field | null = null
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

    // Puts this queue and storage in step, change by change id.
    const remember = async () => {
      if (entries.get(key) !== entry) return
      let gone: string[] = []
      let written: Item<Field>[] = []
      try {
        await store((queues) => {
          const there = queues.map((q) => parseRec(q, deps.kinds)).find((r) => r && keyOf(r.kind, r.id, r) === key)?.changes ?? []
          gone = [...done]
          const held = new Map(items.map((i) => [i.id, i]))
          // What storage held goes first, in its order, then what is not yet in it. One stored before
          // and not there now was sent by another tab; with no other tab it is still ours.
          items = [
            ...there.filter((c) => !done.has(c.id)).map((c) => held.get(c.id) ?? { ...(c as Item<Field>), stored: true }),
            ...items.filter((i) => !there.some((c) => c.id === i.id) && !(deps.tabs && i.stored)),
          ]
          written = items
          const rest = queues.filter((q) => !is(q, key))
          if (!written.length && !failure) return rest
          const rec: Rec = { kind, id, ...owner, doc: confirmed, changes: written.map((i) => ({ id: i.id, change: i.change })), ...(failure ? { failure } : {}) }
          return [...rest, rec]
        })
        written.forEach((i) => { i.stored = true })
        gone.forEach((i) => done.delete(i))
        if (unsaved) { unsaved = false; emit() }
      } catch {
        if (!unsaved) { unsaved = true; emit() }
      }
    }

    const drop = (item: Item<Field>) => {
      done.add(item.id)
      items = items.filter((i) => i.id !== item.id)
      version += 1
    }
    // The whole thing is deleted: nothing of it can be sent, and that is said once.
    const gone = () => {
      items.forEach((i) => done.add(i.id))
      items = []
      failure = { edit: 'deleted' }
      version += 1
    }
    const drain = async () => {
      await remember()
      while (items.length && !waiting) {
        const item = items[0]
        // Never for someone else.
        if (!isOwner(deps.owner(), owner)) { waiting = true; break }
        sending = 1
        while (sending < items.length && how.together?.(item.change, items[sending].change)) sending += 1
        const out = items.slice(0, sending)
        try {
          confirmed = await how.send(confirmed, item.change, out.slice(1).map((i) => i.change))
          out.forEach(drop)
        } catch (err) {
          const e = err as { response?: { status?: number; data?: { code?: string } } }
          const verdict = !isOwner(deps.owner(), owner) ? 'auth' : err instanceof EditError ? 'rejected' : outboxVerdict(err)
          // Discarded while it was out: whatever became of it is of no more account.
          if (!items.some((i) => i.id === item.id)) continue
          if (verdict === 'gone' || (verdict === 'rejected' && GONE.includes(e.response?.data?.code ?? ''))) gone()
          else if (verdict === 'rejected') {
            out.forEach(drop)
            const partly = err instanceof EditError ? err.partly : undefined
            if (partly) confirmed = partly.doc
            refused = (partly?.lost ?? item.change) as Field
            failure = err instanceof EditError ? { edit: err.edit } : { response: { status: e.response?.status, data: e.response?.data } }
          } else {
            waiting = true
            break
          }
        }
        sending = 0
        emit()
        await remember()
      }
      sending = 0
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
      // One this version cannot draw is still sent; it just shows when answered.
      for (const i of items) {
        try { view = how.apply(view, i.change) } catch { /* left out */ }
      }
      return (snapshot = { view, confirmed, pending: items.length, waiting: waiting && items.length > 0, failure, unsaved, unsure: failure?.edit === 'unsure', version })
    }

    const entry: Entry = {
      kind, id, owner,
      state,
      push: (change) => {
        const next = { id: uuidV4(), change }
        // The same field again replaces what waits for it; the one that is out is left as it went.
        const at = items.findIndex((i, n) => !(running && n < sending) && joinFields(i.change, change) !== null)
        if (at >= 0) drop(items[at])
        items.push(next)
        // The same field again answers a refusal of it.
        if (refused && joinFields(refused, change) !== null) { failure = null; refused = null }
        if (failure?.edit === 'signal' || failure?.edit === 'checked' || failure?.edit === 'skipped') failure = null
        version += 1
        waiting = false
        emit()
        // Kept before it is sent: the app may not live to hear the answer.
        void remember()
        go()
      },
      retry: () => {
        if (!waiting || !items.length) return
        waiting = false
        emit()
        go()
      },
      adopt: (next, since) => {
        // An answer on its way would write over it.
        if (running || (since !== undefined && since !== version)) return
        confirmed = next
        // A read taken makes any that left before it old.
        version += 1
        // It has been read: what an unanswered change did is what it says.
        if (failure?.edit === 'unsure') {
          failure = { edit: failure.more ? 'skipped' : 'checked' }
          emit()
          void remember()
        } else emit()
      },
      say: (next) => {
        // The good end of another change does not wipe a refusal nobody may have read yet.
        if (next || !refused) { failure = next; refused = null }
        version += 1
        emit()
        void remember()
      },
      dismiss: () => {
        if (failure?.edit === 'unsure') return
        failure = null
        emit()
        void remember()
      },
      discard: () => {
        items.forEach((i) => done.add(i.id))
        items = []
        waiting = false
        if (failure?.edit !== 'unsure') failure = null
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
      make(rec.kind, rec.id, { user_id: rec.user_id, server_url: rec.server_url }, rec.doc, rec)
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
    get<D, F extends Field>(kind: string, id: number): EditQueue<D, F> | null {
      const me = deps.owner()
      return (me && (entries.get(keyOf(kind, id, me)) as EditQueue<D, F> | undefined)) || null
    },
    /** That queue, made around `doc` when there is none; null for nobody signed in. */
    open<D, F extends Field>(kind: string, id: number, doc: D): EditQueue<D, F> | null {
      const me = deps.owner()
      if (!me) return null
      const entry = entries.get(keyOf(kind, id, me)) ?? make(kind, id, me, doc)
      notify()
      return entry as EditQueue<D, F>
    },
    /** The thing is deleted: so are its changes. */
    remove(kind: string, id: number) {
      const me = deps.owner()
      return me ? forget((k, i, o) => k === kind && i === id && isOwner(me, o)) : Promise.resolve()
    },
    /** The account is deleted. Its owner is named whole: ids repeat from server to server. */
    removeForUser: (owner: SessionOwner) => forget((_k, _i, o) => isOwner(owner, o)),
    /** How many changes of the account signed in are still to be sent. */
    pending: () => mine().reduce((n, e) => n + e.state().pending, 0),
    /** What was refused and has not been seen; the same list until it changes. */
    refused() {
      const next = mine().flatMap((e) => {
        const s = e.state()
        const f = s.failure
        return f ? [{ kind: e.kind, id: e.id, name: String((s.confirmed as { name?: unknown }).name ?? ''), failure: f }] : []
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
