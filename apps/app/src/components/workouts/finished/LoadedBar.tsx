import { useState } from 'react'
import { Platform, View, useWindowDimensions } from 'react-native'
import { GUTTER } from '../../ui/ContentColumn'
import { Shapes } from '../../progress/Shapes'
import { sleeveShapes } from '../../progress/liftLayout'
import { useBreakpoint } from '../../../lib/useBreakpoint'

const BAR_H = 62
const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true }

const SMALL = { h: 30, w: 200 }

/** A workout as its bar, a plate for a set: at the head of a page it comes in from the page's edge,
 *  `small` stands under a line of a list. Decoration, the line beside it says the same. */
export function LoadedBar({ groups, small }: { groups: number[]; small?: boolean }) {
  const { lg } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg
  const window = useWindowDimensions()
  const [width, setWidth] = useState(() => window.width - GUTTER * 2)
  if (!groups.length) return null
  if (small) {
    return (
      <View {...HIDDEN} style={{ width: SMALL.w, height: SMALL.h + 4, pointerEvents: 'none' }}>
        <Shapes shapes={sleeveShapes(groups, SMALL.w, 20, 0, SMALL.h)} />
      </View>
    )
  }
  return (
    <View {...HIDDEN} testID="workout-bar" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: BAR_H + 4, pointerEvents: 'none' }}>
      <Shapes shapes={sleeveShapes(groups, width, wide ? 60 : 90, wide ? 0 : -GUTTER, BAR_H)} />
    </View>
  )
}
