import { useCallback, useEffect, useState } from 'react'
import { buildTimeline, type TimelineState } from './buildTimeline'

interface Marks {
  startedAt: number
  responseAt: number | null
  failedAt: number | null
}

function evaluate(marks: Marks, now: number, reduced: boolean): TimelineState {
  const rel = (t: number | null) => (t === null ? null : t - marks.startedAt)
  return buildTimeline({ elapsed: now - marks.startedAt, responseAt: rel(marks.responseAt), failedAt: rel(marks.failedAt), reduced })
}

const same = (a: TimelineState, b: TimelineState) => a.phase === b.phase && a.caption === b.caption && a.errorShown === b.errorShown

/**
 * The one clock of the building screen. It is told what happened (an answer, a failure) and wakes
 * only when buildTimeline says something is due. Nothing else on the screen keeps a timer for state.
 */
export function useBuildScheduler(reduced: boolean) {
  const [marks, setMarks] = useState<Marks>(() => ({ startedAt: Date.now(), responseAt: null, failedAt: null }))
  const [snap, setSnap] = useState<TimelineState>(() => evaluate(marks, marks.startedAt, reduced))

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = () => {
      const now = Date.now()
      const next = evaluate(marks, now, reduced)
      setSnap((prev) => (same(prev, next) ? prev : next))
      if (next.nextAt !== null) timer = setTimeout(tick, Math.max(0, marks.startedAt + next.nextAt - now))
    }
    tick()
    return () => clearTimeout(timer)
  }, [marks, reduced])

  const markResponse = useCallback(() => setMarks((m) => (m.responseAt === null ? { ...m, responseAt: Date.now() } : m)), [])
  const markFailed = useCallback(() => setMarks((m) => (m.failedAt === null ? { ...m, failedAt: Date.now() } : m)), [])
  // Try again starts over: the bar comes back down for it.
  const retry = useCallback(() => setMarks({ startedAt: Date.now(), responseAt: null, failedAt: null }), [])

  return { snap, markResponse, markFailed, retry }
}
