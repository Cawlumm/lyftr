import { FINISH_BEAT_MS } from './barMotion'
import { BEAT, LAST_BEAT, type Beat } from './buildingStage'

// What the building screen is doing at a moment, as a pure function of the time since its pictures
// were ready and what the request has said. Nothing here reads a clock or holds state: the
// scheduler (useBuildScheduler) owns the clock and asks.
//
// Beats 0-2 (the bare bar and the large plates) run on time while the request is out. The small
// plates wait for the answer, so a slow server holds the bar on the large plates and never shows a
// plan as saved that was not; an answer that is already in changes nothing about the pace.

// Milliseconds each beat lasts, indexed by beat. The last entry is the finish (three hops, see barMotion), which ends the build.
const FULL_MS = [420, 420, 420, 360, 360, 350, FINISH_BEAT_MS] as const
// Reduced motion: no hold and no lift, the plates simply appear on a steady beat.
const REDUCED_MS = [300, 450, 450, 450, 450, 0, 300] as const
// The beat that needs the server's answer before it can start.
const GATED_BEAT = BEAT.smallLeft
/** A failure shows its error after the beat it landed in, but never later than this. */
export const ERROR_MAX_WAIT_MS = 320

export type CaptionKind = 'split' | 'match' | 'save' | 'ready' | 'fact'
export interface Caption {
  kind: CaptionKind
  /** Which of the plan's facts to show, counted over the beats that show one. Only for kind 'fact'. */
  factIndex: number | null
}

export interface TimelineInput {
  /** Milliseconds since the pictures were ready. */
  elapsed: number
  /** When the answer came, on the same clock; null while it is out (negative: it came first). */
  responseAt: number | null
  /** When the request failed, same clock; null if it has not. */
  failedAt: number | null
  reduced: boolean
}

export interface TimelineState {
  beat: Beat
  caption: Caption
  /** The failure's error is due on screen. The timeline is frozen at `errorAt` from then. */
  errorShown: boolean
  errorAt: number | null
  done: boolean
  /** The next moment (same clock) at which this state changes by itself, or null. */
  nextAt: number | null
}

export function beatStarts(responseAt: number | null, reduced: boolean): number[] {
  const d = reduced ? REDUCED_MS : FULL_MS
  const starts = [0]
  for (let i = 1; i <= LAST_BEAT; i++) {
    let s = starts[i - 1] + d[i - 1]
    if (i === GATED_BEAT) s = Math.max(s, responseAt ?? Infinity)
    starts.push(s)
  }
  return starts
}

function beatAt(starts: number[], at: number): Beat {
  let beat = 0
  for (let i = 0; i <= LAST_BEAT; i++) if (starts[i] <= at) beat = i
  return beat as Beat
}

function captionFor(beat: Beat, starts: number[], responseAt: number | null): Caption {
  if (beat === BEAT.lift) return { kind: 'ready', factIndex: null }
  if (beat === BEAT.bare) return { kind: 'split', factIndex: null }
  // The hold keeps the last plate's caption. A beat shows a plan fact when the answer was already
  // in as it began; the ones before it keep their stage words, and facts count from the first.
  const shown = beat === BEAT.hold ? BEAT.smallRight : beat
  const isFact = (k: number) => responseAt !== null && responseAt <= starts[k]
  if (!isFact(shown)) return { kind: shown <= BEAT.largeRight ? 'match' : 'save', factIndex: null }
  let before = 0
  for (let k = BEAT.largeLeft; k < shown; k++) if (isFact(k)) before++
  return { kind: 'fact', factIndex: before }
}

export function buildTimeline({ elapsed, responseAt, failedAt, reduced }: TimelineInput): TimelineState {
  const starts = beatStarts(responseAt, reduced)
  let errorAt: number | null = null
  if (failedAt !== null) {
    const f = Math.max(failedAt, 0)
    // Failure means no answer, so the beat it landed in is the one on a timeline with none.
    const open = beatStarts(-Infinity, reduced)
    const next = open.find((s) => s > f)
    errorAt = Math.min(Math.max(next ?? f, f), f + ERROR_MAX_WAIT_MS)
  }
  const errorShown = errorAt !== null && elapsed >= errorAt
  const at = errorShown ? (errorAt as number) : elapsed
  const beat = beatAt(starts, at)
  const end = starts[LAST_BEAT] + (reduced ? REDUCED_MS : FULL_MS)[LAST_BEAT]
  const done = !errorShown && at >= end
  let nextAt: number | null = null
  if (!errorShown && !done) {
    const upcoming = [...starts, end, ...(errorAt !== null ? [errorAt] : [])].filter((s) => Number.isFinite(s) && s > at)
    nextAt = upcoming.length ? Math.min(...upcoming) : null
  }
  return { beat, caption: captionFor(beat, starts, responseAt), errorShown, errorAt, done, nextAt }
}
