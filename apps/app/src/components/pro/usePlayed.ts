import { useEffect } from 'react'
import { Easing, useSharedValue, withDelay, withTiming } from 'react-native-reanimated'
import { useMotion } from '../../lib/useMotion'
import { PRO_MOTION } from '../../theme/lyftrMotion'

/** 0 to 1, `after` ms into the scene; back at 0 for the next time it comes round. */
export function usePlayed(on: boolean, after: number, ms: number, easing = Easing.linear as (n: number) => number) {
  const { reduced } = useMotion()
  const k = useSharedValue(reduced ? 1 : 0)
  useEffect(() => {
    if (reduced) { k.value = 1; return }
    k.value = on ? withDelay(after, withTiming(1, { duration: ms, easing })) : withDelay(PRO_MOTION.preview.outMs, withTiming(0, { duration: 0 }))
  }, [on, reduced, after, ms, easing, k])
  return k
}
