// The one clock a walk plays on. Every part of the climb reads where it stands on the UI thread;
// the landings' taps and the end are timed beside it, and a touch jumps to the end.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AccessibilityInfo } from 'react-native'
import { cancelAnimation, Easing, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'
import { haptic } from '../../lib/haptics'
import { useMotion } from '../../lib/useMotion'
import type { Played } from './useWalk'
import { landing, timeline, type Timeline } from './walk'

export interface Clock {
  t: SharedValue<number>
  /** null when nothing moves: nothing to play, or motion is reduced. */
  line: Timeline | null
  /** The walk, if there is one, is over. */
  done: boolean
  /** Reduced motion: the end is there at once and only fades in. */
  faded: boolean
  /** The plates are measured and can be seen: the walk starts. */
  ready: () => void
  finish: () => void
}

/** `says` is what a screen reader hears, once a walk. */
export function useWalkClock(play: Played['play'], of: number, says: string): Clock {
  const { reduced } = useMotion()
  const line = useMemo(() => (play && !reduced ? timeline(play.walk, play.to, of) : null), [play, of, reduced])
  const t = useSharedValue(line ? 0 : 1e9)
  const [seen, setSeen] = useState(false)
  const [ended, setEnded] = useState(0)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const stop = () => { timers.current.forEach(clearTimeout); timers.current = [] }
  const id = play?.id ?? 0

  useLayoutEffect(() => {
    if (line) t.value = 0
    // A new walk, not a new render of the same one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  useEffect(() => {
    if (!id || !seen) return
    AccessibilityInfo.announceForAccessibility(says)
    if (!line) { setEnded(id); return }
    t.value = 0
    t.value = withTiming(line.total, { duration: line.total, easing: Easing.linear })
    timers.current = [
      ...line.legs.flatMap((leg) => (leg.hop ? [setTimeout(haptic.tap, landing(leg.hop))] : [])),
      setTimeout(() => setEnded(id), line.total),
    ]
    return stop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, seen])

  const done = !id || ended === id || !line
  return {
    t,
    line,
    done,
    faded: !!id && reduced,
    ready: () => setSeen(true),
    finish: () => {
      if (done) return
      stop()
      cancelAnimation(t)
      t.value = line!.total
      setEnded(id)
    },
  }
}
