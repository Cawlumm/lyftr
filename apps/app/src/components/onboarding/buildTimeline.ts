import { READY_MS } from '../../theme/lyftrMotion'

// What the building screen is doing at a moment, as a pure function of the time since it opened and
// what the request has said. Nothing here reads a clock or holds state: the scheduler
// (useBuildScheduler) owns the clock and asks.

/** The last answer has to land before the plan can be ready, however fast the server is. */
export const LANDED_MS = 650
/** Reduced motion: how long the finished icon stands still before the plan. */
const REDUCED_READY_MS = 900
/** A wait long enough to say something new. */
export const LONG_WAIT_MS = 1500

export type BuildPhase = 'waiting' | 'ready' | 'done'
export type CaptionKind = 'split' | 'match' | 'ready'

export interface TimelineInput {
  /** ms since the step opened (or since Try again). */
  elapsed: number
  /** When the answer came, on the same clock; null while it is out. */
  responseAt: number | null
  /** When the request failed, same clock; null if it has not. */
  failedAt: number | null
  reduced: boolean
}

export interface TimelineState {
  phase: BuildPhase
  caption: CaptionKind
  /** The failure's error is due on screen. */
  errorShown: boolean
  /** The next moment (same clock) at which this state changes by itself, or null. */
  nextAt: number | null
}

export function buildTimeline({ elapsed, responseAt, failedAt, reduced }: TimelineInput): TimelineState {
  const waitCaption: CaptionKind = elapsed >= LONG_WAIT_MS ? 'match' : 'split'
  if (failedAt !== null) {
    const at = Math.max(failedAt, LANDED_MS)
    const errorShown = elapsed >= at
    return { phase: 'waiting', caption: waitCaption, errorShown, nextAt: errorShown ? null : at }
  }
  if (responseAt === null) return { phase: 'waiting', caption: waitCaption, errorShown: false, nextAt: elapsed < LONG_WAIT_MS ? LONG_WAIT_MS : null }
  const readyAt = Math.max(responseAt, LANDED_MS)
  const doneAt = readyAt + (reduced ? REDUCED_READY_MS : READY_MS)
  if (elapsed < readyAt) return { phase: 'waiting', caption: waitCaption, errorShown: false, nextAt: readyAt }
  return { phase: elapsed < doneAt ? 'ready' : 'done', caption: 'ready', errorShown: false, nextAt: elapsed < doneAt ? doneAt : null }
}
