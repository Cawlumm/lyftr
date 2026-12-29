import { useEffect, useRef, useState, type RefObject } from 'react'
import { Image, Platform, Pressable, Text, View, useWindowDimensions } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated'
import { LinearGradient } from 'expo-linear-gradient'
import { router } from 'expo-router'
import { AppText, interactive, linkProps } from '../ui'
import { haptic } from '../../lib/haptics'
import { useMotion } from '../../lib/useMotion'
import { PLATE_SLIDE, PLATE_SWAP } from '../../theme/lyftrMotion'
import { useTheme } from '../../theme/useTheme'
import { PLANK } from '../dashboard/rackArt'
import { ART, BAR } from './liftArt'
import { BAR_H, ROW, barScale, barTip, stillShapes, type BarPlate, type RowSize, type Still } from './liftLayout'
import { Shapes } from './Shapes'

export interface RackRow {
  key: number
  name: string
  /** What is written beside the name: the weight really lifted and the reps. */
  value: string
  /** The row as a screen reader says it: the numbers, not the plates. */
  label: string
  /** A line under the value: how many reps a body lift gained. A space keeps its place on a look back. */
  note?: string
  draw: { kind: 'bar'; on: BarPlate[]; all: BarPlate[][] } | (Still & { kind?: never })
}

const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true }
const BREAK = 'simple' as const

// One plate of one side. It stays mounted and slides off or on; only transform and opacity move.
function SlidePlate({ plate, side, on, half, line, z, order, count, before }: {
  plate: BarPlate; side: 1 | -1; on: boolean; half: number; line: number; z: number; order: number
  /** Plates on a side now, and in the load before this one (left off where every change slides). */
  count: number; before?: RefObject<number>
}) {
  const { reduced } = useMotion()
  const off = useSharedValue(on ? 0 : 1)
  // 0 where it changes in its place, 1 where it slides.
  const travel = useSharedValue(1)
  useEffect(() => {
    const to = on ? 0 : 1
    if (reduced) { off.value = to; return }
    if (before) {
      const swapped = plate.index < (on ? before.current : count)
      travel.value = swapped ? 0 : 1
      if (swapped) {
        off.value = on ? withTiming(0, { duration: PLATE_SWAP.inMs }) : withDelay(PLATE_SWAP.holdMs, withTiming(1, { duration: PLATE_SWAP.outMs }))
        return
      }
      if (on) { off.value = withDelay((plate.index - before.current) * PLATE_SLIDE.onStepMs, withSpring(0, PLATE_SLIDE.spring)); return }
    }
    off.value = on
      ? withDelay(PLATE_SLIDE.onDelayMs + order * PLATE_SLIDE.onStepMs, withSpring(0, PLATE_SLIDE.spring))
      : withDelay(order * PLATE_SLIDE.offStepMs, withTiming(1, { duration: PLATE_SLIDE.offMs }))
    // A change of `on` is what moves it; how many there are is read as that happens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, order, off, reduced])
  const moving = useAnimatedStyle(() => ({
    opacity: Math.max(0, 1 - off.value * 1.1),
    transform: [{ translateX: side * travel.value * off.value * PLATE_SLIDE.distance * z }, { scaleX: side }],
  }))
  return (
    <Animated.View
      testID={`plate-${plate.key}`}
      style={[{ position: 'absolute', left: half + side * plate.x * z - (plate.w * z) / 2, top: line + (-plate.d / 2 - 2) * z, width: plate.w * z, height: (plate.d + 4) * z, zIndex: 10 + plate.index }, moving]}
    >
      <Image source={plate.image} resizeMode="stretch" style={{ width: '100%', height: '100%' }} />
    </Animated.View>
  )
}

// The bar's end, over the plates' backs, from the face of the last one.
function BarEnd({ side, tip, half, line, z }: { side: 1 | -1; tip: number; half: number; line: number; z: number }) {
  const { reduced } = useMotion()
  const { isDark } = useTheme()
  const at = useSharedValue(tip * z)
  useEffect(() => {
    at.value = reduced ? tip * z : withSpring(tip * z, PLATE_SLIDE.spring)
  }, [tip, z, at, reduced])
  const moving = useAnimatedStyle(() => ({ transform: [{ translateX: side * at.value }] }))
  return (
    <Animated.View style={[{ position: 'absolute', top: line - BAR_H / 2, height: BAR_H, width: half, left: side > 0 ? half : 0, zIndex: 30 }, moving]}>
      <LinearGradient colors={BAR[isDark ? 'dark' : 'light']} style={{ flex: 1 }} />
    </Animated.View>
  )
}

/**
 * A loaded bar whose plates slide off and on as the load changes. `all`: every load it is given.
 * `steady`, for one that is slid through: a plate that takes another's place changes there, and the
 * old one stands until it has, so the bar is never empty; only what is more or less slides.
 */
export function SlidingBar({ draw, width, size, z, steady = false }: { draw: Extract<RackRow['draw'], { kind: 'bar' }>; width: number; size: RowSize; z: number; steady?: boolean }) {
  const { isDark } = useTheme()
  const half = width / 2
  // Every plate this bar wears on any look, so one that comes back slides the way it left.
  const every = new Map(draw.all.flat().map((p) => [p.key, p]))
  const worn = new Set(draw.on.map((p) => p.key))
  const tip = barTip(draw.on)
  const count = draw.on.length
  // The plates' effects run before this one, so they still read the load before.
  const before = useRef(count)
  useEffect(() => { before.current = count })
  return (
    <>
      <LinearGradient colors={BAR[isDark ? 'dark' : 'light']} style={{ position: 'absolute', left: 0, right: 0, top: size.line - BAR_H / 2, height: BAR_H, borderRadius: 3 }} />
      {[...every.values()].sort((a, b) => a.index - b.index).map((p) => [1, -1].map((s) => (
        <SlidePlate
          key={`${p.key}:${s}`} plate={p} side={s as 1 | -1} on={worn.has(p.key)} half={half} line={size.line} z={z}
          count={count} before={steady ? before : undefined}
          order={worn.has(p.key) ? p.index : Math.max(0, p.index - draw.on.length)}
        />
      )))}
      <BarEnd side={1} tip={tip} half={half} line={size.line} z={z} />
      <BarEnd side={-1} tip={tip} half={half} line={size.line} z={z} />
    </>
  )
}

export const POST = { w: 22, h: 525, inset: 18 } as const

/** The lifts hanging on the rack, each as what it is done with. `onOpen` is left off a picture. */
export function LiftRack({ rows, label, short = false, hrefOf }: {
  rows: RackRow[]
  label: string
  short?: boolean
  hrefOf: (row: RackRow) => string
}) {
  const { isDark } = useTheme()
  const { fontScale } = useWindowDimensions()
  const [width, setWidth] = useState(0)
  const [height, setHeight] = useState(0)
  const size = short ? ROW.short : ROW.tall
  const z = barScale(rows.flatMap((r) => (r.draw.kind === 'bar' ? r.draw.all : [])), width, size)
  // At large text the words need the room the posts would have taken.
  const pad = fontScale > 1.3 ? 8 : 48
  return (
    <View
      testID="lift-rack" role="group" aria-label={label}
      onLayout={(e) => { setWidth(e.nativeEvent.layout.width); setHeight(e.nativeEvent.layout.height) }}
      style={{ paddingTop: 4, paddingBottom: 14 }}
    >
      {[{ left: POST.inset }, { right: POST.inset }].map((side, i) => (
        <View key={i} {...HIDDEN} pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, width: POST.w, borderRadius: 10, overflow: 'hidden', opacity: isDark ? 0.82 : 1, ...side }}>
          {/* The picture is cut to the rack; only one taller than it (large text) stretches it. */}
          <Image source={ART.post} resizeMode="stretch" style={{ width: POST.w, height: Math.max(POST.h, height) }} />
        </View>
      ))}
      {rows.map((row) => {
        const href = hrefOf(row)
        return (
          <Pressable
            key={row.key}
            {...linkProps(href, () => { haptic.select(); router.navigate(href as never) })}
            accessibilityLabel={row.label}
            className={`active:opacity-80 ${interactive('hover:opacity-90', { inset: true })}`}
          >
            <View className="flex-row flex-wrap items-baseline justify-between gap-x-2" style={{ paddingHorizontal: pad }}>
              <AppText variant="subheading" className="min-w-0 shrink text-[15.5px] leading-[20px]">{row.name}</AppText>
              {/* Takes what is left of its line: Android can draw a box cut to its words a hair too narrow, and drop the reps. */}
              <AppText testID="lift-value" variant="numeric" className="shrink-0 grow text-right text-[19px] leading-[23px]" textBreakStrategy={BREAK}>
                {row.value.split(' × ').map((part, i) => (i ? <Text key={i}><Text className="text-tx-secondary"> × </Text>{part}</Text> : part))}
              </AppText>
            </View>
            {row.note ? <AppText variant="bodySemibold" color="secondary" className="text-right text-[13px] leading-[16px]" style={{ paddingHorizontal: pad }}>{row.note}</AppText> : null}
            <View {...HIDDEN} style={{ height: size.box, overflow: 'hidden', pointerEvents: 'none' }}>
              {width ? (
                row.draw.kind === 'bar'
                  ? <SlidingBar draw={row.draw} width={width} size={size} z={z} />
                  : <Shapes shapes={stillShapes(row.draw, width, size)} />
              ) : null}
            </View>
          </Pressable>
        )
      })}
      <LinearGradient
        {...(Platform.OS === 'web' ? { 'aria-hidden': true } : {})} pointerEvents="none" colors={PLANK}
        style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 12, borderRadius: 6 }}
      />
    </View>
  )
}
