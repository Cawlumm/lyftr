import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { type EditQueue, type UiMessage } from '@lyftr/shared'
import { editQueues, useAuthStore } from '../lib/lyftr'
import { useCurrentServerUrl } from '../lib/pendingUploads'

// One thing read and changed one part at a time, through its write queue (lib/lyftr.ts `editQueues`,
// which keeps what is not yet sent on the phone): a finished workout, a program.

/** How often changes waiting for signal are tried again while the page is up. */
export const RETRY_MS = 15_000

export interface Edits<D, C> {
  /** `held`: the copy already open, whose rows keep their keys. */
  read: (held: D | undefined) => Promise<D>
  undoOf: (doc: D, change: C) => C | null
  /** Whether the server takes one part at a time; undefined until it has said. */
  parts: boolean | undefined
}

export function useQueuedEdits<D, C>(kind: string, id: number, edits: Edits<D, C>) {
  const owner = `${useAuthStore((s) => s.user?.id)}@${useCurrentServerUrl()}:${id}`
  // The one kept for this account, also one made again from what was kept on the phone.
  const queue = useSyncExternalStore(editQueues.subscribe, () => editQueues.get<D, C>(kind, id), () => editQueues.get<D, C>(kind, id))
  const [error, setError] = useState<UiMessage | null>(null)
  // Deleted on the server: the copy held is not drawn as if it still existed.
  const [gone, setGone] = useState(false)
  const [loading, setLoading] = useState(true)
  const [retryKey, setRetryKey] = useState(0)
  const [undo, setUndo] = useState<{ id: number; change: C; back: C } | null>(null)
  const counted = useRef(0)
  const latest = useRef(edits)
  latest.current = edits

  useEffect(() => { if (edits.parts !== undefined) editQueues.setParts(kind, id, edits.parts) }, [kind, id, edits.parts, queue])

  const read = useCallback(async () => {
    await editQueues.hydrated
    const held = editQueues.get<D, C>(kind, id)?.state()
    let doc: D
    try {
      doc = await latest.current.read(held?.confirmed)
    } catch (err) {
      const code = (err as { response?: { data?: { code?: string } } }).response?.data?.code
      if (code === 'PROGRAM_NOT_FOUND' || code === 'WORKOUT_NOT_FOUND') {
        await editQueues.remove(kind, id)
        setGone(true)
      }
      throw err
    }
    setGone(false)
    const now = editQueues.get<D, C>(kind, id)
    // Changes still waiting name rows by the keys they have; a fresh read would rename a row added
    // since. One made or answered while the read was out makes the read old.
    if (now) { if (!now.state().pending) now.adopt(doc, held?.version) }
    else editQueues.open<D, C>(kind, id, doc, latest.current.parts)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, id, owner])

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

  // Read again on coming back to the page: a workout finished since leaves new weights (#40).
  const focused = useRef(false)
  useFocusEffect(useCallback(() => {
    if (!focused.current) { focused.current = true; return }
    editQueues.get(kind, id)?.retry()
    read().catch(() => {})
  }, [kind, id, read]))

  const subscribe = useCallback((l: () => void) => queue?.subscribe(l) ?? (() => {}), [queue])
  const state = useSyncExternalStore(subscribe, () => queue?.state() ?? null, () => queue?.state() ?? null)

  const change = useCallback((next: C, undoable = true) => {
    if (!queue) return
    // Not taken while the last one is not known of.
    if (queue.state().failure?.edit === 'unsure') { queue.push(next); return }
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

  const waiting = !!state?.waiting || state?.failure?.edit === 'unsure'
  useEffect(() => {
    if (!waiting || !queue) return
    const timer = setInterval(queue.retry, RETRY_MS)
    const active = AppState.addEventListener('change', (s) => { if (s === 'active') queue.retry() })
    return () => { clearInterval(timer); active?.remove() }
  }, [waiting, queue])

  // A refused change is not one to take back.
  const failed = state?.failure
  useEffect(() => { if (failed) setUndo(null) }, [failed])

  return useMemo(() => ({
    doc: gone ? null : state?.view ?? null,
    state,
    loading: loading && !state,
    error: state && !gone ? null : error,
    reload: () => setRetryKey((k) => k + 1),
    change,
    undo,
    takeBack,
    closeUndo: () => setUndo(null),
    waiting: !!state?.waiting,
    failure: state?.failure ?? null,
    dismiss: () => queue?.dismiss(),
    discard: () => queue?.discard(),
    unsaved: state?.unsaved ?? false,
    retry: () => queue?.retry(),
    /** True once every change is answered; false while some wait for signal. */
    settled: () => queue?.settled() ?? Promise.resolve(true),
    forget: () => { editQueues.remove(kind, id) },
  }), [state, gone, loading, error, change, undo, takeBack, waiting, queue, kind, id])
}
