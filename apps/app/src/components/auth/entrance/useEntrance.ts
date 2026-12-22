import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react'
import { cancelAnimation, Easing, useSharedValue, withTiming } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { markEntranceSeen, readEntranceSeen } from '../../../lib/entranceSeen'
import { ENTRANCE_MOTION as M } from '../../../theme/lyftrMotion'
import { preloadPictures } from '../../onboarding/preloadArt'
import { BRAND_IMAGES } from '../../ui/brand'
import { ENTRANCE_EVENTS as E } from './entranceEvents'
import type { EntranceShowProps } from './EntranceShow'
import { loadShow } from './loadShow'

/** Where he is from where he rests, in shares of his picture, and how large. */
export interface Offset {
  x: number
  y: number
  k: number
}
/**
 * `wait`: not decided, or his pictures are on their way. `play`: coming in. `stand`: it is over, or
 * was walked away from. `jump`: there is none this time, so the quick jump.
 */
export type EntrancePhase = 'wait' | 'play' | 'stand' | 'jump'

/** The entrance of one visit to Welcome. `may` is false where there can be none. */
export function useEntrance(may: boolean) {
  const [phase, setPhase] = useState<EntrancePhase>(may ? 'wait' : 'jump')
  // The same, for what is asked between two renders.
  const now = useRef(phase)
  const move = useCallback((from: EntrancePhase, to: EntrancePhase) => {
    if (now.current !== from) return false
    now.current = to
    setPhase(to)
    return true
  }, [])
  const [Show, setShow] = useState<ComponentType<EntranceShowProps> | null>(null)
  // ms of the entrance; before it starts, less than none.
  const clock = useSharedValue(-1)
  const where = useRef<((ms: number) => Offset) | null>(null)

  useEffect(() => {
    if (now.current !== 'wait') return
    const giveUp = () => move('wait', 'jump')
    const id = setTimeout(giveUp, M.giveUpMs)
    void readEntranceSeen().then((seen) => {
      if (seen) return void giveUp()
      // The still picture first: it is what the quick jump needs, so nothing of the entrance's may hold
      // it up on a slow line.
      void preloadPictures('welcome', [BRAND_IMAGES.mascotBuddy]).then(() => {
        if (now.current !== 'wait') return
        // Its code and data are no part of the app's: only someone about to see it fetches them.
        loadShow().then((m) => setShow(() => m.EntranceShow), giveUp)
      })
    })
    return () => clearTimeout(id)
  }, [move])

  const over = useCallback(() => {
    move('play', 'stand')
  }, [move])

  /** His pictures are all there. */
  const start = useCallback(
    (offsetAt: (ms: number) => Offset) => {
      if (!move('wait', 'play')) return
      where.current = offsetAt
      // As it starts, not as it ends: whatever goes wrong in it is not met again.
      markEntranceSeen()
      clock.value = 0
      clock.value = withTiming(E.endMs, { duration: E.endMs, easing: Easing.linear }, (done) => {
        'worklet'
        if (done) scheduleOnRN(over)
      })
    },
    [move, clock, over],
  )

  /** The screen is being left: ends it, and says where he was. */
  const leave = useCallback((): Offset | null => {
    if (move('wait', 'stand') || !move('play', 'stand')) return null
    const at = where.current!(clock.value)
    cancelAnimation(clock)
    clock.value = E.endMs
    return at
  }, [move, clock])

  return { phase, clock, Show: phase === 'wait' || phase === 'play' ? Show : null, start, leave }
}
export type Entrance = ReturnType<typeof useEntrance>
