import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import Animated, { FadeOut, LinearTransition } from 'react-native-reanimated'
import { useMotion } from '../../lib/useMotion'

// A deleted row fades and the list closes up (spec 2.9). Reanimated plays `exiting` only on
// unmount and reads it from the props the row last rendered, so the delete is two steps: mark the
// row as leaving (it renders with `exiting`), then drop it from the list. Rows that leave any other
// way (another day, a reload) never carry `exiting`, so only a delete animates. Under reduced
// motion the row is dropped at once.
export function useRemoval(remove: (id: number) => void) {
  const [leaving, setLeaving] = useState<number | null>(null)
  const { reduced } = useMotion()
  useEffect(() => {
    if (leaving === null) return
    remove(leaving)
    setLeaving(null)
  }, [leaving, remove])
  const begin = useCallback((id: number) => {
    if (reduced) remove(id)
    else setLeaving(id)
  }, [reduced, remove])
  return { leaving, begin }
}

interface Props {
  leaving: boolean
  /** Close the gap when a sibling goes. A FlatList does this on its cells (`itemLayoutAnimation`). */
  closeUp?: boolean
  children: ReactNode
}

// Wrapped, not classed: an Animated.View takes no className on web (as ActiveFilters).
export function RemovableRow({ leaving, closeUp = false, children }: Props) {
  const { reduced, base } = useMotion()
  return (
    <Animated.View
      exiting={leaving && !reduced ? FadeOut.duration(base) : undefined}
      layout={closeUp && !reduced ? LinearTransition.duration(base) : undefined}
    >
      <View>{children}</View>
    </Animated.View>
  )
}
