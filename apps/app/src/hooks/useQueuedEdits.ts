import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { editNow, type EditQueue, type UiMessage } from '@lyftr/shared'
import { editQueues, useAuthStore } from '../lib/lyftr'
import { useCurrentServerUrl } from '../lib/pendingUploads'

// One thing read and changed: a finished workout, a program. A change to a field of something the
// server has waits without signal (lib/lyftr.ts `editQueues`); everything else is made at once, on
// the thing as just read, and never kept (`editNow`).

/** How often what waits, or has to be read again, is tried while the page is up. */
export const RETRY_MS = 15_000
/** How long a change is out before the page is dimmed for it. */
export const DIM_AFTER_MS = 300

export interface Edits<D, C, F> {
  /** `held`: the copy open, whose names for rows are kept. */
  read: (held: D | undefined) => Promise<D>
  /** The change as the field changes that may wait, and what is left of it, which needs signal. */
  split: (doc: D, change: C) => { fields: F[]; rest: C | null }
  apply: (doc: D, change: C) => D
  send: (now: D, change: C, parts: boolean) => Promise<D>
  undoOf: (doc: D, change: C) => C | null
  /** Whether the server takes one part at a time; undefined until it has said. */
  parts: boolean | undefined
  /** Asks it again, when it has not. */
  ask: () => Promise<void>
}

export function useQueuedEdits<D, C, F extends { t: string; patch: object }>(kind: string, id: number, edits: Edits<D, C, F>) {
  const owner = `${useAuthStore((s) => s.user?.id)}@${useCurrentServerUrl()}:${id}`
  // The one kept for this account, also one made again from what was kept on the phone.
  const queue = useSyncExternalStore(editQueues.subscribe, () => editQueues.get<D, F>(kind, id), () => editQueues.get<D, F>(kind, id))
  const [error, setError] = useState<UiMessage | null>(null)
  // Deleted on the server: the copy held is not drawn as if it still existed.
  const [gone, setGone] = useState(false)
  const [loading, setLoading] = useState(true)
  const [retryKey, setRetryKey] = useState(0)
  const [undo, setUndo] = useState<{ id: number; change: C; back: C } | null>(null)
  // The change being made now; `change` once the read has shown there is signal.
  const [now, setNow] = useState<{ change?: C } | null>(null)
  // Changes that need signal are made one after another, never dropped for being quick.
  const chain = useRef(Promise.resolve())
  const acting = useRef(0)
  const counted = useRef(0)
  const latest = useRef(edits)
  latest.current = edits

  const remove = useCallback(async () => {
    await editQueues.remove(kind, id)
    setGone(true)
  }, [kind, id])

  const read = useCallback(async () => {
    await editQueues.hydrated
    const held = editQueues.get<D, F>(kind, id)?.state()
    let doc: D
    try {
      doc = await latest.current.read(held?.confirmed)
    } catch (err) {
      const code = (err as { response?: { data?: { code?: string } } }).response?.data?.code
      if (code === 'PROGRAM_NOT_FOUND' || code === 'WORKOUT_NOT_FOUND') await remove()
      throw err
    }
    setGone(false)
    const open = editQueues.get<D, F>(kind, id)
    // Changes made, answered or read while this read was out make it old.
    if (open) open.adopt(doc, held?.version ?? 0)
    else editQueues.open<D, F>(kind, id, doc)
  }, [kind, id, owner, remove])

  useEffect(() => {
    let left = false
    setError(null)
    setLoading(true)
    read().then(
      () => { if (!left) setLoading(false) },
      (cause) => { if (!left) { setError({ key: 'errors.unknown', cause }); setLoading(false) } },
    )
    return () => { left = true }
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

  const attempt = useCallback(async (change: C, open: EditQueue<D, F>): Promise<boolean> => {
    // Behind one that could not be told: not made, and that is said with it.
    if (open.state().unsure) { open.say({ edit: 'unsure', more: true }); return false }
    setNow({})
    // What was typed before goes first.
    open.retry()
    if (latest.current.parts === undefined) await latest.current.ask()
    // Nothing is decided while the server has not said what it takes.
    const parts = latest.current.parts
    const fresh = () => latest.current.read(open.state().confirmed)
    const result = parts !== undefined && (await open.settled())
      ? await editNow(fresh, (doc) => latest.current.send(doc, change, parts), (doc) => { open.adopt(doc); setNow({ change }) })
      : { failure: { edit: 'signal' as const } }
    if ('doc' in result && result.doc !== undefined) open.adopt(result.doc)
    setNow(null)
    // Said on the queue, which outlives the page.
    open.say(result.failure)
    if (result.failure?.edit === 'deleted') await remove()
    if (result.failure?.edit === 'unsure') read().catch(() => {})
    return !result.failure
  }, [read, remove])

  const later = useCallback(<T,>(task: () => Promise<T> | T): Promise<T> => {
    acting.current += 1
    const run = chain.current.then(task).finally(() => { acting.current -= 1 })
    chain.current = run.then(() => {}, () => {})
    return run
  }, [])

  const change = useCallback((next: C, undoable = true) => {
    if (!queue) return
    // Editing is off then, and the page shows it; what was asked for anyway is said not to be made.
    if (queue.state().unsure) { queue.say({ edit: 'unsure', more: true }); return }
    setUndo(null)
    const run = async () => {
      // A server not heard from is asked again.
      if (latest.current.parts === undefined) await latest.current.ask()
      const view = queue.state().view
      // One without the one-part requests takes nothing that can wait.
      const { fields, rest } = latest.current.parts ? latest.current.split(view, next) : { fields: [], rest: next }
      const back = undoable ? latest.current.undoOf(view, next) : null
      fields.forEach(queue.push)
      if (rest !== null && !(await attempt(rest, queue))) return
      counted.current += 1
      if (back) setUndo({ id: counted.current, change: next, back })
    }
    // Behind one that is out, so the answer to it does not stand over these.
    if (!acting.current && latest.current.parts !== undefined) {
      const view = queue.state().view
      const { fields, rest } = latest.current.parts ? latest.current.split(view, next) : { fields: [], rest: next }
      if (rest === null) {
        const back = undoable ? latest.current.undoOf(view, next) : null
        fields.forEach(queue.push)
        counted.current += 1
        if (back) setUndo({ id: counted.current, change: next, back })
        return
      }
    }
    void later(run)
  }, [queue, attempt, later])

  const takeBack = useCallback(() => {
    if (!undo) return
    setUndo(null)
    change(undo.back, false)
  }, [undo, change])

  const retry = useCallback(() => {
    void latest.current.ask()
    queue?.retry()
    if (queue?.state().unsure) read().catch(() => {})
  }, [queue, read])

  const unsure = !!state?.unsure
  const again = !!state?.waiting || unsure
  useEffect(() => {
    if (!again) return
    const timer = setInterval(retry, RETRY_MS)
    const active = AppState.addEventListener('change', (s) => { if (s === 'active') retry() })
    return () => { clearInterval(timer); active?.remove() }
  }, [again, retry])

  // A refused change is not one to take back.
  const failure = state?.failure ?? null
  useEffect(() => { if (failure) setUndo(null) }, [failure])

  // Locked at once; dimmed only when it is long enough to be seen as a wait.
  const busy = !!now || unsure
  const [dimmed, setDimmed] = useState(false)
  useEffect(() => {
    if (!busy) { setDimmed(false); return }
    const timer = setTimeout(() => setDimmed(true), DIM_AFTER_MS)
    return () => clearTimeout(timer)
  }, [busy])

  return useMemo(() => {
    let doc: D | null = gone ? null : state?.view ?? null
    // What is being added is shown arriving.
    if (doc && now?.change !== undefined) doc = latest.current.apply(doc, now.change)
    return {
      doc,
      state,
      loading: loading && !state,
      error: state && !gone ? null : error,
      reload: () => setRetryKey((k) => k + 1),
      change,
      undo,
      takeBack,
      closeUndo: () => setUndo(null),
      busy,
      dimmed,
      saving: !!now && dimmed,
      waiting: !!state?.waiting,
      failure,
      dismiss: () => queue?.dismiss(),
      discard: () => queue?.discard(),
      unsaved: state?.unsaved ?? false,
      retry,
      /** True once every change is answered; false while some wait for signal. */
      settled: () => queue?.settled() ?? Promise.resolve(true),
      forget: () => { editQueues.remove(kind, id) },
    }
  }, [state, gone, now, busy, dimmed, loading, error, change, undo, takeBack, failure, retry, queue, kind, id])
}
