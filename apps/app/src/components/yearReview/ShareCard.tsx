import { G, Rect, Text as SvgText } from 'react-native-svg'
import { formatDate, useTranslation, type YearReview } from '@lyftr/shared'
import { CARD_W, Card, Drawn } from '../progress/ShareCards'
import { SHARE_FONT } from '../share/fonts'
import { PLANK } from '../dashboard/rackArt'
import { useTheme } from '../../theme/useTheme'
import { summaryOf } from './cards'
import { pegShapes } from './pegs'

// The picture to send: the year in one look, drawn as SVG from the same pegs as the last page, so
// the web can turn the node into a PNG. No body weight is read here.

export const YEAR_CARD_H = 640
// The pegs take what the figures leave: the picture is filled to its foot.
const PEGS_H = 300
const SIDE = 20
const MIDDLE = 'middle'
const INNER = CARD_W - SIDE * 2

// A size that keeps a line on the card (the type averages 0.57 of its size a character).
const fit = (text: string, max: number, base: number) => Math.min(base, Math.floor(max / (Math.max(1, [...text].length) * 0.57)))

export function ShareCard({ review, name, weightUnit }: { review: YearReview; name: string | null; weightUnit: 'lbs' | 'kg' }) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const year = String(review.year)
  const { trio, moved, most } = summaryOf(t, review, weightUnit)
  const counts = (review.months ?? []).map((m) => m.workouts)
  const initials = counts.map((_, i) => Array.from(formatDate(new Date(review.year, i, 1, 12), 'monthShort'))[0])
  const line = (text: string, x: number, y: number, size: number, font: string = SHARE_FONT.bold, max = INNER) => (
    <SvgText x={x} y={y} textAnchor={MIDDLE} fontFamily={font} fontSize={fit(text, max, size)} fill={colors.txPrimary}>{text}</SvgText>
  )
  return (
    <Card height={YEAR_CARD_H} title={name ? t('yearReview.summary.label', { name, year }) : year}>
      <G transform={`translate(${SIDE} 80)`}>
        <Drawn shapes={pegShapes(counts, INNER, PEGS_H)} />
        <Rect x={0} y={PEGS_H} width={INNER} height={14} rx={7} fill={PLANK[0]} />
        {initials.map((m, i) => (
          <SvgText key={i} x={(INNER / initials.length) * (i + 0.5)} y={PEGS_H + 32} textAnchor={MIDDLE} fontFamily={SHARE_FONT.semibold} fontSize={13} fill={colors.txSecondary}>{m}</SvgText>
        ))}
      </G>
      {trio.map((it, i) => (
        <G key={it.label}>
          {line(it.value, SIDE + (INNER / 3) * (i + 0.5), PEGS_H + 150, 28, SHARE_FONT.display, INNER / 3 - 6)}
          {line(it.label, SIDE + (INNER / 3) * (i + 0.5), PEGS_H + 172, 14, SHARE_FONT.semibold, INNER / 3 - 6)}
        </G>
      ))}
      {line(moved, CARD_W / 2, PEGS_H + 214, 18)}
      {most ? line(most, CARD_W / 2, PEGS_H + 240, 16) : null}
      {line(t('yearReview.footer'), CARD_W / 2, YEAR_CARD_H - 52, 12, SHARE_FONT.body)}
    </Card>
  )
}
