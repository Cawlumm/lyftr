import { useRef, useState } from 'react'
import { PanResponder } from 'react-native'

/** `edge`: left of this is iOS's back gesture. `start`: sideways this far before it is a swipe and no
 *  longer a press. `far`: this far on release does it. */
export const SWIPE = { edge: 24, start: 24, far: 56 } as const

/** A sideways swipe: 1 for the next (leftwards), -1 for the one before. */
export function useSwipe(onSwipe: (direction: 1 | -1) => void) {
  const latest = useRef(onSwipe)
  latest.current = onSwipe
  // Where the finger came down: the gesture's own distance starts again when the swipe takes over.
  const from = useRef(0)
  const [pan] = useState(() => PanResponder.create({
    // Taken from what is under the finger, a grip or the scroll, only once it is plainly sideways.
    onMoveShouldSetPanResponderCapture: (_, g) => {
      from.current = g.moveX - g.dx
      return from.current >= SWIPE.edge && Math.abs(g.dx) > SWIPE.start && Math.abs(g.dx) > 2 * Math.abs(g.dy)
    },
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_, g) => {
      const far = g.moveX - from.current
      if (Math.abs(far) >= SWIPE.far) latest.current(far < 0 ? 1 : -1)
    },
  }))
  return pan.panHandlers
}
