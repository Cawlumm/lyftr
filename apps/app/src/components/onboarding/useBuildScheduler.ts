import { useCallback, useEffect, useState } from 'react'
import { buildTimeline, type TimelineState } from './buildTimeline'

interface Marks {
  readyAt: number | null
  responseAt: number | null
  failedAt: number | null
}
const NONE: Marks = { readyAt: null, responseAt: null, failedAt: null }

export interface BuildSnapshot extends TimelineState {
  /** The pictures are in and the timeline is running. */
  started: boolean
}
const IDLE: BuildSnapshot = {
  started: false,
  beat: 0,
  caption: { kind: 'split', factIndex: null },
  errorShown: false,
  errorAt: null,
  done: false,
  nextAt: null,
}

function evaluate(marks: Marks, now: number, reduced: boolean): BuildSnapshot {
  if (marks.readyAt === null) return IDLE
  const { readyAt } = marks
  const rel = (t: number | null) => (t === null ? null : t - readyAt)
  return { started: true, ...buildTimeline({ elapsed: now - readyAt, responseAt: rel(marks.responseAt), failedAt: rel(marks.failedAt), reduced }) }
}

function same(a: BuildSnapshot, b: BuildSnapshot): boolean {
  return a.started === b.started && a.beat === b.beat && a.caption.kind === b.caption.kind && a.caption.factIndex === b.caption.factIndex && a.errorShown === b.errorShown && a.done === b.done
}

/**
 * The one clock of the building screen. It is told what happened (pictures ready, answer, failure)
 * and wakes only at the next beat boundary to ask buildTimeline what the beat is. Nothing else on
 * the screen keeps a timer for state: the bar and the caption both draw the snapshot it gives.
 */
export function useBuildScheduler(reduced: boolean) {
  const [marks, setMarks] = useState<Marks>(NONE)
  const [snap, setSnap] = useState<BuildSnapshot>(IDLE)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = () => {
      const now = Date.now()
      const next = evaluate(marks, now, reduced)
      setSnap((prev) => (same(prev, next) ? prev : next))
      if (next.nextAt !== null && marks.readyAt !== null) {
        timer = setTimeout(tick, Math.max(0, marks.readyAt + next.nextAt - now))
      }
    }
    tick()
    return () => clearTimeout(timer)
  }, [marks, reduced])

  const markLayersReady = useCallback(() => setMarks((m) => (m.readyAt === null ? { ...m, readyAt: Date.now() } : m)), [])
  const markResponse = useCallback(() => setMarks((m) => (m.responseAt === null ? { ...m, responseAt: Date.now() } : m)), [])
  const markFailed = useCallback(() => setMarks((m) => (m.failedAt === null ? { ...m, failedAt: Date.now() } : m)), [])
  // Try again: the clock stops while the error is up and carries on from the same beat, so the
  // plates already on stay on and nothing replays.
  const retry = useCallback(() => {
    const now = Date.now()
    setMarks((m) => {
      if (m.readyAt === null) return { ...m, responseAt: null, failedAt: null }
      const frozen = evaluate(m, now, reduced)
      const paused = frozen.errorShown && frozen.errorAt !== null ? now - (m.readyAt + frozen.errorAt) : 0
      return { readyAt: m.readyAt + Math.max(0, paused), responseAt: null, failedAt: null }
    })
  }, [reduced])

  return { snap, markLayersReady, markResponse, markFailed, retry }
}
