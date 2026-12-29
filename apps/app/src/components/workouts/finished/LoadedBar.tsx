import { useState } from 'react'
import { Platform, View, useWindowDimensions } from 'react-native'
import { GUTTER } from '../../ui/ContentColumn'
import { Shapes } from '../../progress/Shapes'
import { sleeveShapes } from '../../progress/liftLayout'
import { useBreakpoint } from '../../../lib/useBreakpoint'

const BAR_H = 62
const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true }

// Under a line of a list, and under the line that leads one.
const IN_LIST = { small: { h: 30, w: 200 }, lead: { h: 44, w: 290 } } as const

/** A workout as its bar, a plate for a set: at the head of a page it comes in from the page's edge,
 *  `small` stands under a line of a list, `lead` under the first one. Decoration, the line beside it says the same. */
export function LoadedBar({ groups, small, lead }: { groups: number[]; small?: boolean; lead?: boolean }) {
  const { lg } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg
  const window = useWindowDimensions()
  const [width, setWidth] = useState(() => window.width - GUTTER * 2)
  if (!groups.length) return null
  if (small || lead) {
    const { h, w: most } = IN_LIST[lead ? 'lead' : 'small']
    // A narrow phone keeps room for what stands at the end of the line.
    const w = Math.min(most, window.width - GUTTER * 2 - 24)
    return (
      <View {...HIDDEN} style={{ width: w, height: h + 4, pointerEvents: 'none' }}>
        <Shapes shapes={sleeveShapes(groups, w, 20, 0, h)} />
      </View>
    )
  }
  return (
    <View {...HIDDEN} testID="workout-bar" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: BAR_H + 4, pointerEvents: 'none' }}>
      <Shapes shapes={sleeveShapes(groups, width, wide ? 60 : 90, wide ? 0 : -GUTTER, BAR_H)} />
    </View>
  )
}
