import { useState } from 'react'
import { Platform, View, useWindowDimensions } from 'react-native'
import { GUTTER } from '../../ui/ContentColumn'
import { Shapes } from '../../progress/Shapes'
import { sleeveShapes } from '../../progress/liftLayout'
import { useBreakpoint } from '../../../lib/useBreakpoint'

const BAR_H = 62
const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true }

/** A workout as its bar at the head of a page, a plate for a set: it comes in from the page's edge.
 *  Decoration, the line beside it says the same. */
export function LoadedBar({ groups }: { groups: number[] }) {
  const { lg } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg
  const window = useWindowDimensions()
  const [width, setWidth] = useState(() => window.width - GUTTER * 2)
  if (!groups.length) return null
  return (
    <View {...HIDDEN} testID="workout-bar" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: BAR_H + 4, pointerEvents: 'none' }}>
      <Shapes shapes={sleeveShapes(groups, width, wide ? 60 : 90, wide ? 0 : -GUTTER, BAR_H)} />
    </View>
  )
}
