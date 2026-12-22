import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { createWriteQueue, type UiMessage, type WriteQueue } from '@lyftr/shared'
import { useAuthStore } from '../lib/lyftr'
import { useCurrentServerUrl } from '../lib/pendingUploads'

// One thing read once and changed one part at a time, through a write queue: a finished workout, a
// program.

/** How often changes waiting for signal are tried again while the page is up. */
export const RETRY_MS = 15_000

// A queue outlives its page, so changes waiting for signal are not lost by leaving it. One for each
// thing of each account and server.
export function createQueueStore<D, C>() {
  const queues = new Map<string, { queue: WriteQueue<D, C>; parts: { on: boolean } }>()
  return Object.assign(queues, { clear: () => Map.prototype.clear.call(queues) as void })
}

export interface Edits<D, C> {
  read: (held: D | undefined) => Promise<D>
  apply: (doc: D, change: C) => D
  /** `parts`: what the server takes, as known when the change is sent. */
  send: (confirmed: D, change: C, parts: boolean) => Promise<D>
  undoOf: (doc: D, change: C) => C | null
  /** Whether the server takes one part at a time. */
  parts: boolean
}

export function useQueuedEdits<D, C>(queues: ReturnType<typeof createQueueStore<D, C>>, id: number, edits: Edits<D, C>) {
  const owner = `${useAuthStore((s) => s.user?.id)}@${useCurrentServerUrl()}:${id}`
  const [queue, setQueue] = useState<WriteQueue<D, C> | null>(() => queues.get(owner)?.queue ?? null)
  const [error, setError] = useState<UiMessage | null>(null)
  const [loading, setLoading] = useState(true)
  const [retryKey, setRetryKey] = useState(0)
  const [undo, setUndo] = useState<{ id: number; change: C; back: C } | null>(null)
  const counted = useRef(0)
  const latest = useRef(edits)
  latest.current = edits

  const held = queues.get(owner)
  if (held) held.parts.on = edits.parts
  const read = useCallback(async () => {
    let entry = queues.get(owner)
    const doc = await latest.current.read(entry?.queue.state().confirmed)
    entry = queues.get(owner)
    // Changes still waiting name rows by the keys they have; a fresh read would rename a row added since.
    if (entry) { if (!entry.queue.state().pending) entry.queue.adopt(doc) }
    else {
      entry = {
        parts: { on: latest.current.parts },
        queue: createWriteQueue<D, C>({ doc, apply: (d, c) => latest.current.apply(d, c), send: (d, c) => latest.current.send(d, c, queues.get(owner)?.parts.on ?? false) }),
      }
      queues.set(owner, entry)
    }
    setQueue(entry.queue)
  }, [queues, owner])

  useEffect(() => {
    let gone = false
    setError(null)
    setLoading(true)
    read().then(
      () => { if (!gone) setLoading(false) },
      (cause) => { if (!gone) { setError({ key: 'errors.unknown', cause }); setLoading(false) } },
    )
    return () => { gone = true }
  }, [read, retryKey])

  const subscribe = useCallback((l: () => void) => queue?.subscribe(l) ?? (() => {}), [queue])
  const state = useSyncExternalStore(subscribe, () => queue?.state() ?? null, () => queue?.state() ?? null)

  const change = useCallback((next: C, undoable = true) => {
    if (!queue) return
    const back = undoable ? latest.current.undoOf(queue.state().view, next) : null
    counted.current += 1
    setUndo(back ? { id: counted.current, change: next, back } : null)
    queue.push(next)
  }, [queue])

  const takeBack = useCallback(() => {
    if (!undo || !queue) return
    queue.push(undo.back)
    setUndo(null)
  }, [undo, queue])

  const waiting = !!state?.waiting
  useEffect(() => {
    if (!waiting || !queue) return
    const timer = setInterval(queue.retry, RETRY_MS)
    const active = AppState.addEventListener('change', (s) => { if (s === 'active') queue.retry() })
    return () => { clearInterval(timer); active?.remove() }
  }, [waiting, queue])
  useFocusEffect(useCallback(() => { queue?.retry() }, [queue]))

  // A refused change is not one to take back.
  const failed = state?.failure
  useEffect(() => { if (failed) setUndo(null) }, [failed])

  return useMemo(() => ({
    doc: state?.view ?? null,
    state,
    loading: loading && !state,
    error: state ? null : error,
    reload: () => setRetryKey((k) => k + 1),
    change,
    undo,
    takeBack,
    closeUndo: () => setUndo(null),
    waiting,
    failure: state?.failure ?? null,
    dismiss: () => queue?.dismiss(),
    retry: () => queue?.retry(),
    /** True once every change is answered; false while some wait for signal. */
    settled: () => queue?.settled() ?? Promise.resolve(true),
    forget: () => { queues.delete(owner) },
  }), [state, loading, error, change, undo, takeBack, waiting, queue, queues, owner])
}
