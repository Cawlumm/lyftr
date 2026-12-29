import { useCallback, useRef, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { WEEK_DROP } from '../../theme/lyftrMotion'
import type { RackDay } from './week'

export interface Arriving {
  day: string
  /** Until then the plate is still up and out of sight. */
  falls: boolean
}

// The day of the week whose workout was finished since the page was last seen. It is told while the
// page is still covered, so its plate is not there first and gone again; it falls once the page is in
// front, and only once.
export function useArriving(days: RackDay[], loaded: boolean): Arriving | undefined {
  const done = days.filter((d) => d.how === 'done').map((d) => d.day).join()
  const seen = useRef<string | null>(null)
  const [falls, setFalls] = useState(false)
  const [, settle] = useState(0)
  useFocusEffect(useCallback(() => {
    if (!loaded) return
    // Added to, not replaced: a day whose second workout is running reads as planned for a while.
    const all = `${seen.current ?? ''},${done}`
    if (seen.current === null || !newDay(done, seen.current)) { seen.current = all; return }
    let fell = false
    const settled = () => { fell = false; seen.current = all; setFalls(false); settle((n) => n + 1) }
    const fall = setTimeout(() => { fell = true; setFalls(true) }, WEEK_DROP.waitMs)
    const end = setTimeout(settled, WEEK_DROP.waitMs + WEEK_DROP.doneMs)
    return () => { clearTimeout(fall); clearTimeout(end); if (fell) settled() }
  }, [loaded, done]))
  const day = seen.current === null || !loaded ? undefined : newDay(done, seen.current)
  return day ? { day, falls } : undefined
}

const newDay = (done: string, seen: string) => done.split(',').find((d) => d && !seen.includes(d))
