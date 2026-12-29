import { useEffect, useState } from 'react'
import { Easing, useSharedValue, withTiming } from 'react-native-reanimated'
import { GYM_MOMENT } from '../../../theme/lyftrMotion'

const M = GYM_MOMENT.hop

/** Where a plate of `size` stands as it goes from the front (0) to the back (1) of the stack, round by
 *  the given side. The one coming forward goes from 1 to 0 on the other side. */
export function hopPlace(back: number, side: 1 | -1, size: number) {
  'worklet'
  return { x: side * M.reach * size * Math.sin(Math.PI * back), y: -M.up * back, scale: 1 - (1 - M.scale) * back }
}

/** How far a turn has come, 0 to 1, from the running count. */
export function turnShare(at: number, turn: number) {
  'worklet'
  return Math.max(0, Math.min(1, at - turn + 1))
}

/** Counts the times `id` changes, with a value that runs after the count: a style made of both stands at
 *  the start of the move in the very frame the new content is drawn, so nothing flashes first. */
export function useTurns(id: string | number | undefined, ms: number) {
  const [last, setLast] = useState({ id, turn: 0 })
  if (last.id !== id) setLast({ id, turn: last.turn + 1 })
  const at = useSharedValue(0)
  useEffect(() => {
    if (last.turn) at.value = withTiming(last.turn, { duration: ms, easing: Easing.inOut(Easing.quad) })
  }, [last.turn, ms, at])
  return { turn: last.turn, at }
}
