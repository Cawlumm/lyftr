import type { StorageAdapter } from '../storage'
import type { SessionOwner } from '../types'
import { createWriteQueue, type WriteQueue } from '../utils/writeQueue'

// Changes made one part at a time to something already on the server, kept on the phone until they
// are sent: a program, a finished workout. One queue for each, of one account on one server.

const KEY = 'lyftr_edit_queue'

export interface EditKind<D, C> {
  apply: (doc: D, change: C) => D
  send: (confirmed: D, change: C, parts: boolean) => Promise<D>
  same: (refused: C, next: C) => boolean
}

interface Kept extends SessionOwner {
  kind: string
  id: number
  parts: boolean
  doc: unknown
  pending: unknown[]
  /** Status and body of a refusal not yet seen. */
  failure?: { response: { status?: number; data?: unknown } }
}

interface Entry {
  kind: string
  id: number
  owner: SessionOwner
  parts: boolean
  queue: WriteQueue<any, any>
}

const keyOf = (kind: string, id: number, o: SessionOwner) => `${kind}:${id}:${o.user_id}@${o.server_url}`
const isOwner = (a: SessionOwner | null, b: SessionOwner) => !!a && a.user_id === b.user_id && a.server_url === b.server_url

export function createEditQueues(deps: {
  storage: StorageAdapter
  /** Who is signed in, and where; null for nobody. */
  owner: () => SessionOwner | null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  kinds: Record<string, EditKind<any, any>>
}) {
  const entries = new Map<string, Entry>()
  const listeners = new Set<() => void>()
  let writing = Promise.resolve()
  let written = ''

  const save = () => {
    const kept: Kept[] = []
    for (const e of entries.values()) {
      const s = e.queue.state()
      const response = (s.failure as { response?: { status?: number; data?: unknown } } | null)?.response
      if (!s.pending && !response) continue
      kept.push({
        kind: e.kind, id: e.id, ...e.owner, parts: e.parts, doc: s.confirmed, pending: s.changes,
        ...(response ? { failure: { response: { status: response.status, data: response.data } } } : {}),
      })
    }
    const text = kept.length ? JSON.stringify(kept) : ''
    if (text === written) return
    written = text
    writing = writing.then(() => (text ? deps.storage.set(KEY, text) : deps.storage.remove(KEY))).catch(() => {})
  }
  const changed = () => {
    save()
    listeners.forEach((l) => l())
  }

  const add = (kind: string, id: number, owner: SessionOwner, parts: boolean, doc: unknown, pending?: unknown[], failure?: unknown): Entry => {
    const how = deps.kinds[kind]
    const entry = { kind, id, owner, parts } as Entry
    entry.queue = createWriteQueue<unknown, unknown>({
      doc, pending, failure,
      apply: how.apply,
      same: how.same,
      // Only ever under the session it was made in: anything else waits.
      send: async (confirmed, change) => {
        const waits = () => new Error('waits')
        if (!isOwner(deps.owner(), owner)) throw waits()
        try {
          return await how.send(confirmed, change, entry.parts)
        } catch (err) {
          // Signed out or moved while it was out: the answer is not about the change.
          if (!isOwner(deps.owner(), owner)) throw waits()
          throw err
        }
      },
    })
    entries.set(keyOf(kind, id, owner), entry)
    entry.queue.subscribe(changed)
    return entry
  }

  const hydrated = (async () => {
    try {
      const kept = JSON.parse((await deps.storage.get(KEY)) ?? '[]') as Kept[]
      for (const k of kept) {
        const owner = { user_id: k.user_id, server_url: k.server_url }
        if (!deps.kinds[k.kind] || entries.has(keyOf(k.kind, k.id, owner))) continue
        add(k.kind, k.id, owner, k.parts, k.doc, k.pending, k.failure)
      }
      listeners.forEach((l) => l())
    } catch {
      // Unreadable: nothing was kept.
    }
  })()

  const mine = () => {
    const me = deps.owner()
    return [...entries.values()].filter((e) => isOwner(me, e.owner))
  }

  return {
    hydrated,
    /** The queue of one thing of the account signed in, if there is one. */
    get<D, C>(kind: string, id: number): WriteQueue<D, C> | null {
      const me = deps.owner()
      return (me && (entries.get(keyOf(kind, id, me))?.queue as WriteQueue<D, C> | undefined)) || null
    },
    /** That queue, made around `doc` when there is none; null for nobody signed in. */
    open<D, C>(kind: string, id: number, doc: D, parts: boolean): WriteQueue<D, C> | null {
      const me = deps.owner()
      if (!me) return null
      const entry = entries.get(keyOf(kind, id, me)) ?? add(kind, id, me, parts, doc)
      // A new one: whoever asks for it by name looks again.
      listeners.forEach((l) => l())
      return entry.queue as WriteQueue<D, C>
    },
    /** What the server takes, as last heard. */
    setParts(kind: string, id: number, parts: boolean) {
      const me = deps.owner()
      const entry = me && entries.get(keyOf(kind, id, me))
      if (entry && entry.parts !== parts) { entry.parts = parts; save() }
    },
    /** The thing is gone: so are its changes. */
    remove(kind: string, id: number) {
      const me = deps.owner()
      if (me && entries.delete(keyOf(kind, id, me))) changed()
    },
    /** How many changes of the account signed in are still to be sent. */
    pending: () => mine().reduce((n, e) => n + e.queue.state().pending, 0),
    /** Tries what waits, one thing after another; true when nothing is left waiting. */
    async flush() {
      await hydrated
      let left = 0
      for (const e of mine()) {
        e.queue.retry()
        await e.queue.settled()
        left += e.queue.state().pending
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
      changed()
    },
  }
}

export type EditQueues = ReturnType<typeof createEditQueues>
