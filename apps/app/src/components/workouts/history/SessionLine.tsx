import { useRef, useState, type ComponentRef } from 'react'
import { PanResponder, Platform, View } from 'react-native'
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg'
import { haptic } from '../../../lib/haptics'
import { useTheme } from '../../../theme/useTheme'
import { ChartTooltip } from '../../ui'
import { NoFigures } from '../../ui/NoFigures'
import { niceScale, pickXTicks } from '../chartTicks'
import { LINE, monotonePath } from '../ExerciseHistoryChart'

export interface Session {
  /** Under the line. */
  date: string
  /** In the reader's unit. */
  value: number
  /** A best when it was done. */
  best: boolean
  /** The whole of it for a screen reader: the day, the value, the set. */
  said: string
}

const PAD = 10
const TOP = 26
const AXIS = 20
/** Between the line's lowest point and the ground, for the first value under it. */
const FOOT = 20
const LABEL = 13
const DATE = 11
/** Sideways this far before it is a drag and no longer the page's scroll. */
const DRAG = 6
const width1 = (s: string, size: number) => s.length * size * 0.6

/**
 * A lift over time: a dot for each session, gold for a best, the first and the last value written at
 * the line. A finger or the mouse along it, or the arrow keys, say which session is meant; what that
 * one was is shown elsewhere (`onShow`), so nothing covers the line.
 */
export function SessionLine({ data, width, height, label, whole, format, over, kept, onShow, onKeep }: {
  data: Session[]
  width: number
  height: number
  label: string
  /** The values are counts. */
  whole?: boolean
  format: (v: number) => string
  /** The session under the finger, the mouse or the keys. */
  over: number | null
  /** The one that stays marked after it. */
  kept: number | null
  onShow: (i: number | null) => void
  /** Tapped, or where a drag ended. A tap on the one that is kept lets it go: `null`. */
  onKeep: (i: number | null) => void
}) {
  const { colors, brand } = useTheme()
  const node = useRef<ComponentRef<typeof View>>(null)
  const left = useRef(0)
  const at = useRef<number | null>(null)

  const shown = over ?? kept
  const lo = Math.min(...data.map((d) => d.value))
  const hi = Math.max(...data.map((d) => d.value))
  // Reps get at least 4 of room, weights at least 5% of the value: small changes read as small.
  const scale = niceScale(lo, hi, 3, whole, whole ? 4 : Math.max(1, Math.abs(hi) * 0.05))
  const ground = height - AXIS
  const plot = ground - FOOT - TOP
  const step = data.length > 1 ? (width - 2 * PAD) / (data.length - 1) : 0
  const pts = data.map((d, i) => ({ x: PAD + i * step, y: TOP + (1 - (d.value - scale.lo) / (scale.hi - scale.lo || 1)) * plot }))

  const show = (i: number | null) => {
    if (i !== null && i !== shown) haptic.select()
    onShow(i)
  }
  // Read when the finger moves, long after this pan was made.
  const now = useRef({ show, onKeep, step, last: data.length - 1 })
  now.current = { show, onKeep, step, last: data.length - 1 }
  const [pan] = useState(() => {
    const under = (pageX: number) => {
      const { step: by, last } = now.current
      return Math.max(0, Math.min(last, Math.round((pageX - left.current - PAD) / (by || 1))))
    }
    const move = (pageX: number) => {
      const i = under(pageX)
      if (i === at.current) return
      at.current = i
      now.current.show(i)
    }
    const end = () => {
      if (at.current !== null) now.current.onKeep(at.current)
      at.current = null
    }
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: () => {
        node.current?.measureInWindow((x) => { left.current = x })
        return false
      },
      onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > DRAG && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderGrant: (_, g) => move(g.moveX || g.x0),
      onPanResponderMove: (_, g) => move(g.moveX),
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
    })
  })

  if (data.length < 2 || width <= 0) return null
  // Weights in an unknown unit are no numbers (useDisplayUnit); reps still draw.
  if (data.some((d) => Number.isNaN(d.value))) return <NoFigures height={height} />

  const last = data.length - 1
  const ticks = pickXTicks(pts.map((p) => p.x), data.map((d) => width1(d.date, DATE)), PAD, width - PAD)
  // Smaller where they stand close, and never so large that two touch.
  const dot = Math.max(1.6, Math.min(4, step * 0.32))
  const gold = Math.max(3, Math.min(6, step * 0.45))
  const mark = shown !== null && shown <= last ? pts[shown] : null
  // On the side the line does not leave by, or arrive from.
  const above = { first: data[1].value <= data[0].value, last: data[last].value >= data[last - 1].value }
  const native = Platform.OS !== 'web'
  const by = (d: number) => {
    const i = Math.max(0, Math.min(last, (shown ?? (d > 0 ? -1 : last + 1)) + d))
    haptic.select()
    onKeep(i)
  }

  return (
    <View
      ref={node}
      collapsable={false}
      testID="session-line"
      {...(native ? {
        ...pan.panHandlers,
        accessible: true,
        accessibilityRole: 'adjustable' as const,
        accessibilityLabel: label,
        accessibilityValue: { text: data[shown ?? last].said },
        accessibilityActions: [{ name: 'increment' }, { name: 'decrement' }],
        onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => by(e.nativeEvent.actionName === 'increment' ? 1 : -1),
      } : null)}
    >
      <Svg width={width} height={height}>
        <Line x1={0} y1={ground} x2={width} y2={ground} stroke={colors.border} strokeWidth={1.5} />
        {mark ? <Line x1={mark.x} y1={TOP - 14} x2={mark.x} y2={ground} stroke={colors.txPrimary} strokeWidth={1.5} opacity={0.35} /> : null}
        <Path d={monotonePath(pts)} fill="none" stroke={LINE} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        {pts.map((p, i) => (data[i].best ? null : <Circle key={i} cx={p.x} cy={p.y} r={dot} fill={LINE} />))}
        {pts.map((p, i) => (data[i].best ? <Circle key={i} testID="session-best" cx={p.x} cy={p.y} r={gold} fill={brand.warning} stroke={colors.base} strokeWidth={gold > 4 ? 2 : 1} /> : null))}
        {mark ? <Circle testID="session-shown" cx={mark.x} cy={mark.y} r={8} fill={data[shown!].best ? brand.warning : LINE} stroke={colors.txPrimary} strokeWidth={2.5} /> : null}
        {([0, last] as const).map((i) => (
          <SvgText
            key={i ? 'last' : 'first'}
            x={i ? width - 1 : 1}
            y={pts[i].y + ((i ? above.last : above.first) ? -13 : 22)}
            fontSize={LABEL} fontWeight="700" fill={colors.txPrimary} textAnchor={i ? 'end' : 'start'}
          >
            {format(data[i].value)}
          </SvgText>
        ))}
        {ticks.map((i) => (
          <SvgText key={i} x={i === 0 ? 1 : i === last ? width - 1 : pts[i].x} y={height - 4} fontSize={DATE} fill={colors.txSecondary} textAnchor={i === 0 ? 'start' : i === last ? 'end' : 'middle'}>
            {data[i].date}
          </SvgText>
        ))}
        {native ? pts.map((p, i) => (
          <Circle
            key={i} testID={`chart-point-${i}`} cx={p.x} cy={p.y} r={Math.max(16, step / 2)} fill="transparent"
            onPress={() => { haptic.select(); onKeep(kept === i ? null : i) }}
          />
        )) : null}
      </Svg>
      <ChartTooltip
        label={label} width={width} height={height} points={pts} describe={(i) => [data[i].said]} tooltip={false}
        selected={shown} onSelect={show} onPick={(i) => onKeep(kept === i ? null : i)}
      />
    </View>
  )
}
