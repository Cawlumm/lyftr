import type { ReactNode } from 'react'
import { Platform } from 'react-native'
import { Asset } from 'expo-asset'
import Svg, { Defs, G, Image as SvgImage, LinearGradient, Rect, Stop, Text as SvgText } from 'react-native-svg'
import { useTheme } from '../../theme/useTheme'
import { BRAND_IMAGES } from '../ui/brand'
import { POLE, POLE_STOPS, SKY } from '../ui/objects/hues'
import { PLANK } from '../dashboard/rackArt'
import { SHARE_FONT } from '../share/fonts'
import { ART, BAR, SHELF_INK } from './liftArt'
import { ROW, barScale, barShapes, stillShapes, type Shape, type TowerLayout } from './liftLayout'
import type { RackRow } from './LiftRack'
import { POST } from './LiftRack'
import { BEFORE_OPACITY, GROUND, MASCOT } from './Tower'

// The two pictures to send: the rack and the tower, drawn as SVG from the same shapes as the screen.

export const CARD_W = 360
const RACK_X = 8
const RACK_W = CARD_W - RACK_X * 2
const HEAD = 70
const FOOT = 44
const NAMES = 22
const ROW_H = NAMES + ROW.tall.box
// A line more for a row that says how many reps it gained.
const NOTE = 15
// The mark and the wordmark as they were drawn (218 by 96), side by side.
const MARK = 26
const WORD = { w: 59, h: 26 }
// How a picture that is not its box's shape is laid in: the post from its top, the mascot whole.
const FROM_TOP = 'xMidYMin slice'
const WHOLE = 'xMidYMid meet'

const noteOf = (row: RackRow) => (row.note?.trim() ? NOTE : 0)
const rackHeight = (rows: RackRow[]) => rows.reduce((h, r) => h + ROW_H + noteOf(r), 14)
export const barsCardHeight = (rows: RackRow[]) => HEAD + rackHeight(rows) + FOOT
export const towerCardHeight = (layout: TowerLayout) => HEAD + layout.height + FOOT

// The browser needs the picture's address; native takes the module.
const href = (image: number) => (Platform.OS === 'web' ? Asset.fromModule(image).uri : image)

const Picture = ({ image, x, y, w, h, flip, fit = 'none' }: { image: number; x: number; y: number; w: number; h: number; flip?: boolean; fit?: string }) => (
  <G transform={flip ? `translate(${x + w} ${y}) scale(-1 1)` : `translate(${x} ${y})`}>
    <SvgImage href={href(image) as number} width={w} height={h} preserveAspectRatio={fit} />
  </G>
)

export const Drawn = ({ shapes }: { shapes: Shape[] }) => (
  <>
    {shapes.map((s, i) => ('image' in s
      ? <Picture key={i} {...s} />
      : <Rect key={i} x={s.x} y={s.y} width={s.w} height={s.h} rx={s.r ?? 0} fill={`url(#tr-${s.fill})`} />))}
  </>
)

// A size that keeps a line on the card (the type averages 0.57 of its size a character).
const fit = (text: string, base: number) => Math.min(base, Math.floor((CARD_W - 40) / (Math.max(1, [...text].length) * 0.57)))

export function Card({ height, title, children }: { height: number; title: string; children: ReactNode }) {
  const { isDark, colors } = useTheme()
  const [top, middle] = SKY[isDark ? 'dark' : 'light']
  const gradient = (id: string, from: string, to: string) => (
    <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <Stop offset="0" stopColor={from} />
      <Stop offset="1" stopColor={to} />
    </LinearGradient>
  )
  return (
    <Svg width="100%" height="100%" viewBox={`0 0 ${CARD_W} ${height}`}>
      <Defs>
        {gradient('tr-sky', top, middle)}
        {gradient('tr-bar', BAR[isDark ? 'dark' : 'light'][0], BAR[isDark ? 'dark' : 'light'][1])}
        {gradient('tr-shelf', SHELF_INK, PLANK[1])}
        <LinearGradient id="tr-pole" x1="0" y1="0" x2="1" y2="0">
          {POLE[isDark ? 'dark' : 'light'].map((color, i) => <Stop key={i} offset={POLE_STOPS[i]} stopColor={color} />)}
        </LinearGradient>
        {gradient('tr-plank', PLANK[0], PLANK[1])}
      </Defs>
      <Rect x={0} y={0} width={CARD_W} height={height} fill={colors.base} />
      <Rect x={0} y={0} width={CARD_W} height={height} fill="url(#tr-sky)" />
      <SvgText x={20} y={44} fontFamily={SHARE_FONT.display} fontSize={fit(title, 25)} fill={colors.txPrimary}>{title}</SvgText>
      {children}
      <Picture image={BRAND_IMAGES.logoMark as number} x={20} y={height - MARK - 10} w={MARK} h={MARK} fit={WHOLE} />
      <Picture image={(isDark ? BRAND_IMAGES.wordmarkWhite : BRAND_IMAGES.wordmarkNavy) as number} x={20 + MARK + 6} y={height - WORD.h - 10} w={WORD.w} h={WORD.h} fit={WHOLE} />
    </Svg>
  )
}

export function BarsCard({ title, rows }: { title: string; rows: RackRow[] }) {
  const { colors } = useTheme()
  const size = ROW.tall
  const z = barScale(rows.flatMap((r) => (r.draw.kind === 'bar' ? [r.draw.on] : [])), RACK_W, size)
  const rack = rackHeight(rows)
  const tops = rows.map((_, i) => rows.slice(0, i).reduce((h, r) => h + ROW_H + noteOf(r), 0))
  return (
    <Card height={barsCardHeight(rows)} title={title}>
      <G transform={`translate(${RACK_X} ${HEAD})`}>
        {[POST.inset, RACK_W - POST.inset - POST.w].map((x) => <Picture key={x} image={ART.post} x={x} y={0} w={POST.w} h={rack} fit={FROM_TOP} />)}
        {rows.map((r, i) => (
          <G key={r.key} transform={`translate(0 ${tops[i]})`}>
            <SvgText x={46} y={16} fontFamily={SHARE_FONT.bold} fontSize={14} fill={colors.txPrimary}>{[...r.name].length > 22 ? `${[...r.name].slice(0, 21).join('')}…` : r.name}</SvgText>
            <SvgText x={RACK_W - 46} y={16} textAnchor="end" fontFamily={SHARE_FONT.display} fontSize={16} fill={colors.txPrimary}>{r.value}</SvgText>
            {noteOf(r) ? <SvgText x={RACK_W - 46} y={31} textAnchor="end" fontFamily={SHARE_FONT.bold} fontSize={12} fill={colors.txSecondary}>{r.note}</SvgText> : null}
            <G transform={`translate(0 ${NAMES + noteOf(r)})`}>
              <Drawn shapes={r.draw.kind === 'bar' ? barShapes(r.draw.on, RACK_W, size.line, z) : stillShapes(r.draw, RACK_W, size)} />
            </G>
          </G>
        ))}
        <Rect x={0} y={rack - 12} width={RACK_W} height={12} rx={6} fill="url(#tr-plank)" />
      </G>
    </Card>
  )
}

export function TowerCard({ title, layout }: { title: string; layout: TowerLayout }) {
  const { isDark } = useTheme()
  return (
    <Card height={towerCardHeight(layout)} title={title}>
      <G transform={`translate(0 ${HEAD})`}>
        <G opacity={BEFORE_OPACITY[isDark ? 'dark' : 'light']}>
          {[...layout.before].reverse().map((p, i) => <Picture key={i} {...p} />)}
        </G>
        {[...layout.plates].reverse().map((p, i) => <Picture key={i} {...p} />)}
        <Rect x={0} y={layout.height - GROUND} width={CARD_W} height={GROUND} fill="url(#tr-plank)" />
        <Picture image={BRAND_IMAGES.mascotLookup as number} x={CARD_W - MASCOT} y={layout.height - MASCOT + 8} w={MASCOT} h={MASCOT} fit={WHOLE} />
      </G>
    </Card>
  )
}
