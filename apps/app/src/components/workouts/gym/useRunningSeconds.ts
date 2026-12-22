import { useEffect, useState } from 'react'
import { MAX_DURATION_SECONDS } from '@lyftr/shared'

/** A set stopwatch's time now, re-derived from its stamp each tick; `base` alone when not running. */
export function useRunningSeconds(since: number | undefined, base = 0): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (since == null) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [since])
  if (since == null) return base
  return Math.min(MAX_DURATION_SECONDS, base + Math.max(0, Math.round((now - since) / 1000)))
}
