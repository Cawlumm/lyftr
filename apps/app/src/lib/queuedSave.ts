
// How long a save waits for the server before it keeps the entry on the phone and moves on.
// The request is not aborted at that point: it carries on and its result feeds the outbox.
export const SAVE_WAIT_MS = 4000

// Just enough of an outbox for one save; both queues (workouts, logs) fit it.
type Sent = { outcome: 'sent' }
type Failed = { outcome: 'retry' | 'auth' | 'lapsed' | 'rejected' | 'gone'; error: any }

export interface SaveOutbox<E extends { client_id: string }, S extends Sent = Sent> {
  enqueue: (entry: E) => Promise<void>
  attempt: (clientId: string) => Promise<S | Failed>
  remove: (clientId: string) => Promise<void>
}

export type QueuedSave<S extends Sent = Sent> = { status: 'saved'; sent: S } | { status: 'queued'; clientId: string }

// The one save for everything that waits on a phone. The entry is written to the outbox
// first, so it is on the phone before any request leaves; then the server gets `waitMs`.
//   answered 2xx           -> 'saved' with the sent attempt (the server's answer is in it); the entry is already gone
//   our server refused it  -> entry removed, this throws (the form stays and says why)
//   anything else          -> 'queued': the outbox uploads it later
// Rejects, changing nothing, when the write to the outbox fails.
export async function runQueuedSave<E extends { client_id: string }, S extends Sent>(
  outbox: SaveOutbox<E, S>,
  entry: E,
  waitMs: number = SAVE_WAIT_MS,
): Promise<QueuedSave<S>> {
  await outbox.enqueue(entry)

  const attempt = outbox.attempt(entry.client_id)
  let timer: ReturnType<typeof setTimeout> | undefined
  const waited = new Promise<'late'>((resolve) => { timer = setTimeout(() => resolve('late'), waitMs) })
  const result = await Promise.race([attempt, waited]).finally(() => clearTimeout(timer))

  if (result !== 'late' && result.outcome === 'sent') return { status: 'saved', sent: result as S }
  // 'gone': saved before and deleted since (the app died between the save and clearing the
  // form). Saying so beats a "saved on this phone" that saves nothing.
  if (result !== 'late' && (result.outcome === 'rejected' || result.outcome === 'gone')) {
    await outbox.remove(entry.client_id)
    throw result.error
  }
  return { status: 'queued', clientId: entry.client_id }
}
