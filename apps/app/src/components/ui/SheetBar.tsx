import { useEffect, useRef, useState } from 'react'
import { View, useWindowDimensions } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated'
import { LinearGradient } from 'expo-linear-gradient'
import { plateLoad, type PlateSet } from '@lyftr/shared'
import { useMotion } from '../../lib/useMotion'
import { useTheme } from '../../theme/useTheme'
import { PLATE_SLIDE } from '../../theme/lyftrMotion'
import { BAR } from '../progress/liftArt'
import { BAR_H, barPlates, barTip, type BarPlate } from '../progress/liftLayout'

// The loaded bar at the head of a sheet that changes a lift's weight: the real plates for it, both
// sides from one list. The first change of a sheet moves in full, later ones a short way, and none
// while a button is held.
export const SHEET_PLATE = { far: 74, near: 16, ms: 90 } as const

export function SheetBar({ weight, unit, plates, held = false }: {
  /** In the person's unit, as plates are. */
  weight: number
  unit: 'lbs' | 'kg'
  plates: PlateSet
  /** A button is held down: show the end state at once. */
  held?: boolean
}) {
  const { isDark } = useTheme()
  const { reduced } = useMotion()
  const short = useWindowDimensions().height < 700
  const height = short ? 50 : 66
  const [width, setWidth] = useState(0)
  const worn = barPlates(plateLoad(weight, plates).side, unit)
  const tip = barTip(worn)
  // As tall as the sheet has room for, and narrower when the bar would not fit.
  const z = Math.min((height - 8) / 156, width ? (width / 2 - 4) / (tip + 6) : 1)
  const changes = useRef(0)
  const before = useRef(weight)
  if (before.current !== weight) {
    before.current = weight
    changes.current += 1
  }
  const travel = reduced || held || !changes.current ? 0 : changes.current === 1 ? SHEET_PLATE.far : SHEET_PLATE.near

  return (
    <View
      testID="sheet-bar"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height, overflow: 'hidden' }}
    >
      <LinearGradient colors={BAR[isDark ? 'dark' : 'light']} style={{ position: 'absolute', left: 0, right: 0, top: height / 2 - BAR_H / 2, height: BAR_H, borderRadius: 3 }} />
      {width > 0 ? worn.map((plate) => ([1, -1] as const).map((side) => (
        <Plate key={`${plate.key}:${side}`} plate={plate} side={side} middle={width / 2} line={height / 2} z={z} travel={travel} />
      ))) : null}
    </View>
  )
}

// A plate that was not on the bar slides in from outside; one that stays does not move.
function Plate({ plate, side, middle, line, z, travel }: { plate: BarPlate; side: 1 | -1; middle: number; line: number; z: number; travel: number }) {
  const off = useSharedValue(travel)
  useEffect(() => {
    off.value = travel > SHEET_PLATE.near ? withSpring(0, PLATE_SLIDE.spring) : withTiming(0, { duration: SHEET_PLATE.ms })
    // Once, as it goes on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const moving = useAnimatedStyle(() => ({ transform: [{ translateX: side * off.value }, { scaleX: side }] }))
  return (
    <Animated.Image
      testID="sheet-plate"
      source={plate.image}
      resizeMode="stretch"
      style={[{ position: 'absolute', left: middle + side * plate.x * z - (plate.w * z) / 2, top: line - (plate.d / 2 + 2) * z, width: plate.w * z, height: (plate.d + 4) * z }, moving]}
    />
  )
}
