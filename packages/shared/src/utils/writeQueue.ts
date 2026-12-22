// Changes to one row, sent in the order made. What is shown is the server's copy with every change
// still to be sent laid over it, so a refused one goes back by itself and the last word wins.

export interface WriteState<D> {
  view: D
  /** The server's own copy, as last answered. */
  confirmed: D
  pending: number
  /** No answer came: the changes are kept, in order, until retry(). */
  waiting: boolean
  /** What the server said to the last change it refused. */
  failure: unknown
}

export interface WriteQueue<D, C> {
  state: () => WriteState<D>
  push: (change: C) => void
  retry: () => void
  /** A fresh read. Changes still to be sent stay on top of it. */
  adopt: (doc: D) => void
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
}): WriteQueue<D, C> {
  let confirmed = opts.doc
  let pending: C[] = []
  let waiting = false
  let failure: unknown = null
  let running = false
  let snapshot: WriteState<D> | null = null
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
        failure = null
      } catch (err) {
        if (unanswered(err)) {
          waiting = true
          break
        }
        pending = pending.slice(1)
        failure = err
      }
      emit()
    }
    running = false
    emit()
    rest()
  }

  return {
    state: () => (snapshot ??= { view: pending.reduce(opts.apply, confirmed), confirmed, pending: pending.length, waiting, failure }),
    push: (change) => {
      pending = [...pending, change]
      failure = null
      emit()
      void drain()
    },
    retry: () => {
      if (!waiting) return
      waiting = false
      emit()
      void drain()
    },
    adopt: (doc) => {
      // An answer on its way would write over it.
      if (running) return
      confirmed = doc
      emit()
    },
    dismiss: () => {
      failure = null
      emit()
    },
    settled: () => (running ? new Promise((resolve) => idle.push(resolve)) : Promise.resolve(!pending.length)),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}
