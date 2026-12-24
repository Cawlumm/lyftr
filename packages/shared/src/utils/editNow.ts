import { outboxVerdict } from '../client'
import type { EditFailure } from '../stores/editQueues'
import { EditError } from './edits'

export interface Now<D> {
  /** The document as the server holds it after, when that is known. */
  doc?: D
  /** Null when the change was made. `unsure`: it may or may not have been. */
  failure: EditFailure | null
}

/**
 * A change that needs signal, made now and never kept: the document is read, then the change made on
 * what it holds. A read that gets no answer means nothing was tried. A write that gets none means it
 * cannot be told, and the caller takes no more changes until it has read the document again.
 */
export async function editNow<D>(read: () => Promise<D>, send: (now: D) => Promise<D>, arriving: (now: D) => void): Promise<Now<D>> {
  let now: D | undefined
  try {
    now = await read()
    arriving(now)
    return { doc: await send(now), failure: null }
  } catch (err) {
    const e = err as { response?: { status?: number; data?: { code?: string } } }
    const status = e.response?.status
    const code = e.response?.data?.code
    if (code === 'PROGRAM_NOT_FOUND' || code === 'WORKOUT_NOT_FOUND' || status === 410) return { failure: { edit: 'deleted' } }
    if (err instanceof EditError) return { doc: now, failure: { edit: err.edit } }
    if (outboxVerdict(err) === 'rejected') return { doc: now, failure: { response: { status, data: e.response?.data } } }
    // Nothing was written: the read failed, or an answer came that did not take it.
    if (now === undefined || (status && status < 500 && status !== 408)) return { doc: now, failure: { edit: 'signal' } }
    return { doc: now, failure: { edit: 'unsure' } }
  }
}
