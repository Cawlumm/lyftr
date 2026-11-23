import { useState } from 'react'
import { Platform, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import Svg, { Path, Circle, Line, Text as SvgText, Defs, LinearGradient, Stop } from 'react-native-svg'
import { formatNumber, useTranslation } from '@lyftr/shared'
import { AppText, ChartTooltip } from '../ui'
import { pickXTicks } from './chartTicks'
import { useTheme } from '../../theme/useTheme'

// Weight-progression chart for ExerciseDetail. Ported from web's recharts LineChart
// (monotone line #0891b2, per-point dots, x-axis date ticks, tap-to-read replacing the
// hover tooltip) and extended for mobile with a real Y AXIS — left-gutter weight ticks +
// faint gridlines on a "nice" rounded scale (web hid its Y axis; on a phone the values
// aren't otherwise readable). react-native-svg only (Expo-Go safe).
export interface ChartPoint {
  /** x-axis label, already formatted as web's 'M/d'. */
  date: string
  /** y value in the user's display unit (web's displayWeight(max_weight)). */
  weight: number
  /** Optional second line for the tap-to-read bubble (e.g. a full date). */
  sub?: string
}

const STROKE = '#0891b2' // web Line stroke / dot fill (cyan-600)

// Monotone cubic (Fritsch–Carlson) path — matches recharts' type="monotone" curve so the
// line reads identically to web rather than as straight segments.
function monotonePath(pts: { x: number; y: number }[]): string {
  const n = pts.length
  if (n < 2) return ''
  const dx: number[] = [], dy: number[] = [], m: number[] = []
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1].x - pts[i].x
    dy[i] = pts[i + 1].y - pts[i].y
    m[i] = dy[i] / dx[i]
  }
  const tan: number[] = [m[0]]
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) tan[i] = 0
    else tan[i] = (m[i - 1] + m[i]) / 2
  }
  tan[n - 1] = m[n - 2]
  let d = `M ${pts[0].x} ${pts[0].y}`
  for (let i = 0; i < n - 1; i++) {
    const c1x = pts[i].x + dx[i] / 3
    const c1y = pts[i].y + (tan[i] * dx[i]) / 3
    const c2x = pts[i + 1].x - dx[i] / 3
    const c2y = pts[i + 1].y - (tan[i + 1] * dx[i]) / 3
    d += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${pts[i + 1].x} ${pts[i + 1].y}`
  }
  return d
}

// Round `x` to a "nice" 1/2/5/10 magnitude — the classic axis-tick heuristic, so the Y
// scale lands on human numbers (200 / 220 / 240) instead of raw data min/max.
function niceNum(x: number, round: boolean): number {
  const exp = Math.floor(Math.log10(x))
  const frac = x / Math.pow(10, exp)
  let nf: number
  if (round) nf = frac < 1.5 ? 1 : frac < 3 ? 2 : frac < 7 ? 5 : 10
  else nf = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10
  return nf * Math.pow(10, exp)
}

// A padded, rounded [lo, hi] domain + evenly-spaced tick values for the Y axis.
function niceScale(min: number, max: number, count = 3): { lo: number; hi: number; ticks: number[] } {
  if (max - min < 1e-9) return { lo: min - 1, hi: min + 1, ticks: [min] } // flat line
  const step = niceNum((max - min) / (count - 1), true)
  const lo = Math.floor(min / step) * step
  const hi = Math.ceil(max / step) * step
  const ticks: number[] = []
  for (let v = lo; v <= hi + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100)
  return { lo, hi, ticks }
}

const LABEL_FONT = 10
const textWidth = (s: string) => s.length * LABEL_FONT * 0.6

export function ExerciseHistoryChart({
  data,
  width,
  unit,
  height = 132,
  readoutNote,
  label,
  highlight,
  selected: selectedProp,
  onSelect,
  onPick,
  formatValue,
  hideBubble,
}: {
  data: ChartPoint[]
  width: number
  unit: string
  height?: number
  /** Trailing descriptor in the tap bubble's first line ("{weight} {unit} · {note}").
   *  Defaults to "Max weight" (ExerciseDetail); pass '' to drop it (e.g. bodyweight). */
  readoutNote?: string
  /** Accessible name (ChartTooltip). Defaults to the weight-progression title. */
  label?: string
  /** Indices drawn as gold dots (e.g. records). */
  highlight?: number[]
  /** Controlled selection when given (null = none); uncontrolled otherwise. */
  selected?: number | null
  onSelect?: (i: number | null) => void
  /** A tap/click/Enter pins point i (web via ChartTooltip, native via the hit layer). */
  onPick?: (i: number) => void
  /** Axis and bubble text for a value. Defaults to "{formatNumber(v)} {unit}". */
  formatValue?: (v: number) => string
  /** Drop the native tap bubble (the caller shows the pick elsewhere). */
  hideBubble?: boolean
}) {
  const { colors, brand } = useTheme()
  const { t } = useTranslation()
  const note = readoutNote ?? t('exercises.detail.maxWeight')
  const [inner, setInner] = useState<number | null>(null)
  const selected = selectedProp !== undefined ? selectedProp : inner
  const setSelected = (v: number | null | ((cur: number | null) => number | null)) => {
    const next = typeof v === 'function' ? v(selected) : v
    if (selectedProp === undefined) setInner(next)
    onSelect?.(next)
  }
  const fmt = formatValue ?? ((v: number) => `${formatNumber(v)} ${unit}`)
  if (data.length < 2 || width <= 0) return null

  const padRight = 12
  const padTop = 12
  const axisH = 18 // room for x-axis date labels below the plot

  const weights = data.map((d) => d.weight)
  const { lo, hi, ticks } = niceScale(Math.min(...weights), Math.max(...weights))
  // Gutter for the Y labels: the longest one plus a 12px gap before the plot.
  const padLeft = Math.max(36, Math.ceil(Math.max(...ticks.map((v) => textWidth(fmt(v))))) + 12)
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - axisH
  const range = hi - lo || 1
  const stepX = data.length > 1 ? plotW / (data.length - 1) : 0
  const xAt = (i: number) => padLeft + i * stepX
  const yAt = (v: number) => padTop + (1 - (v - lo) / range) * plotH
  const pts = data.map((d, i) => ({ x: xAt(i), y: yAt(d.weight) }))

  const xTicks = pickXTicks(pts.map((p) => p.x), data.map((d) => textWidth(d.date)), padLeft, width - padRight)
  const hl = new Set(highlight ?? [])

  const sel = selected != null ? pts[selected] : null

  // Area under the curve = the line path, dropped to the plot baseline and closed.
  const baseline = padTop + plotH
  const areaPath = `${monotonePath(pts)} L ${pts[pts.length - 1].x} ${baseline} L ${pts[0].x} ${baseline} Z`

  return (
    <View>
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id="exHistArea" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={STROKE} stopOpacity={0.22} />
            <Stop offset="1" stopColor={STROKE} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        {/* Y-axis gridlines + weight tick labels */}
        {ticks.map((t) => {
          const y = yAt(t)
          return (
            <Line key={`grid-${t}`} x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke={colors.border} strokeWidth={1} opacity={0.5} />
          )
        })}
        {/* Value + unit (lb/kg) so the axis reads absolutely; the unit is driven by the
            weight_unit setting (values already converted upstream), so it updates on toggle.
            Right-aligned with a gap before the plot so the unit doesn't butt the line. */}
        {ticks.map((t) => (
          <SvgText key={`yl-${t}`} x={padLeft - 12} y={yAt(t) + 3} fontSize={10} fill={colors.txMuted} textAnchor="end">
            {fmt(t)}
          </SvgText>
        ))}

        {/* Gradient area under the curve (drawn under the line). */}
        <Path d={areaPath} fill="url(#exHistArea)" stroke="none" />
        {/* Guide line to the selected point (drawn under the line + dots). */}
        {sel ? (
          <Line x1={sel.x} y1={padTop} x2={sel.x} y2={padTop + plotH} stroke={colors.txMuted} strokeWidth={1} opacity={0.5} />
        ) : null}
        <Path d={monotonePath(pts)} fill="none" stroke={STROKE} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        {pts.map((p, i) => {
          if (hl.has(i)) {
            return (
              <Circle key={i} cx={p.x} cy={p.y} r={selected === i ? 8 : 7}
                fill={brand.warning} stroke="#ffffff" strokeWidth={2.5} />
            )
          }
          return (
            <Circle
              key={i}
              cx={p.x}
              cy={p.y}
              r={selected === i ? 5 : 3}
              fill={selected === i ? '#ffffff' : STROKE}
              stroke={STROKE}
              strokeWidth={selected === i ? 2.5 : 0}
            />
          )
        })}
        {/* Larger transparent hit targets so tapping near a point selects it (touch
            equivalent of recharts' hover tooltip). */}
        {Platform.OS !== 'web' ? pts.map((p, i) => (
          <Circle
            key={`hit-${i}`}
            cx={p.x}
            cy={p.y}
            r={Math.max(12, stepX / 2)}
            fill="transparent"
            onPress={() => {
              Haptics.selectionAsync().catch(() => {})
              setSelected((cur) => (cur === i ? null : i))
              onPick?.(i)
            }}
          />
        )) : null}
        {/* x-axis date ticks */}
        {xTicks.map((i) => {
          const d = data[i]
          return (
            <SvgText
              key={`lbl-${i}`}
              x={pts[i].x}
              y={height - 4}
              fontSize={10}
              fill={colors.txMuted}
              textAnchor={i === data.length - 1 ? 'end' : i === 0 ? 'start' : 'middle'}
            >
              {d.date}
            </SvgText>
          )
        })}
      </Svg>
      <ChartTooltip label={label ?? t('exercises.detail.weightProgression')} width={width} height={height}
        selected={selected} onSelect={setSelected} onPick={onPick} points={pts}
        describe={(i) => [`${fmt(data[i].weight)}${note ? ` · ${note}` : ''}`, data[i].sub ?? data[i].date]} />
      {/* Tap-to-read bubble: mirrors web tooltip content "{weight} {unit} · Max weight". Web
          reads it through ChartTooltip instead. */}
      {sel && selected != null && !hideBubble && Platform.OS !== 'web' ? (
        <View
          pointerEvents="none"
          className="absolute rounded-lg border border-surface-border bg-surface-raised px-2 py-1"
          style={{
            left: Math.min(Math.max(sel.x - 44, padLeft), Math.max(0, width - 88)),
            top: Math.max(sel.y - 34, 0),
          }}
        >
          <AppText variant="caption" style={{ fontVariant: ['tabular-nums'] }}>
            {fmt(data[selected].weight)}{note ? ` · ${note}` : ''}
          </AppText>
          {data[selected].sub ? (
            <AppText variant="caption" color="muted">{data[selected].sub}</AppText>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}
