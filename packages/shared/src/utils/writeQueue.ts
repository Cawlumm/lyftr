// Changes to one row, sent in the order made. What is shown is the server's copy with every change
// still to be sent laid over it, so a refused one goes back by itself and the last word wins.

export interface WriteState<D, C = unknown> {
  view: D
  /** The server's own copy, as last answered. */
  confirmed: D
  pending: number
  /** No answer came: the changes are kept, in order, until retry(). */
  waiting: boolean
  /** What the server said to the last change it refused; it stays until dismissed, or until the
   *  same thing is changed again. */
  failure: unknown
  /** The changes still to be sent, oldest first. */
  changes: C[]
  /** Moves with every change made and every answer. */
  version: number
}

export interface WriteQueue<D, C> {
  state: () => WriteState<D, C>
  push: (change: C) => void
  retry: () => void
  /** A fresh read. Changes still to be sent stay on top of it. `since` is the version the read left
   *  at: one that something has happened after is out of date and is left. */
  adopt: (doc: D, since?: number) => void
  dismiss: () => void
  /** True when everything was sent or refused, false when it stands waiting for signal. */
  settled: () => Promise<boolean>
  subscribe: (listener: () => void) => () => void
}

// No response, or a server or proxy that could not take it: the change is still good.
export const unanswered = (err: unknown): boolean => {
  const status = (err as { response?: { status?: number } } | null)?.response?.status
  return !status || status >= 500 || status === 408 || status === 429
}

export function createWriteQueue<D, C>(opts: {
  doc: D
  apply: (doc: D, change: C) => D
  send: (confirmed: D, change: C) => Promise<D>
  /** Whether `next` changes what `refused` did, which answers the refusal. */
  same?: (refused: C, next: C) => boolean
  /** Changes kept from before: they wait for retry(). */
  pending?: C[]
  failure?: unknown
}): WriteQueue<D, C> {
  let confirmed = opts.doc
  let pending: C[] = opts.pending ?? []
  let waiting = pending.length > 0
  let failure: unknown = opts.failure ?? null
  let refused: C | null = null
  let version = 0
  let running = false
  let snapshot: WriteState<D, C> | null = null
  const listeners = new Set<() => void>()
  let idle: ((sent: boolean) => void)[] = []

  const emit = () => {
    snapshot = null
    listeners.forEach((l) => l())
  }
  const rest = () => {
    const done = idle
    idle = []
    done.forEach((d) => d(!pending.length))
  }

  const drain = async () => {
    if (running || waiting) return
    running = true
    while (pending.length) {
      try {
        const answer = await opts.send(confirmed, pending[0])
        confirmed = answer
        pending = pending.slice(1)
        version += 1
      } catch (err) {
        if (unanswered(err)) {
          waiting = true
          break
        }
        refused = pending[0]
        pending = pending.slice(1)
        version += 1
        failure = err
      }
      emit()
    }
    running = false
    emit()
    rest()
  }

  return {
    state: () => (snapshot ??= { view: pending.reduce(opts.apply, confirmed), confirmed, pending: pending.length, waiting, failure, changes: pending, version }),
    push: (change) => {
      pending = [...pending, change]
      version += 1
      if (refused !== null && opts.same?.(refused, change)) { failure = null; refused = null }
      emit()
      void drain()
    },
    retry: () => {
      if (!waiting) return
      waiting = false
      emit()
      void drain()
    },
    adopt: (doc, since) => {
      // An answer on its way would write over it.
      if (running || (since !== undefined && since !== version)) return
      confirmed = doc
      emit()
    },
    dismiss: () => {
      failure = null
      refused = null
      emit()
    },
    settled: () => (running ? new Promise((resolve) => idle.push(resolve)) : Promise.resolve(!pending.length)),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}
