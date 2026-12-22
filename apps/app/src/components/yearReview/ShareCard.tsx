import { G, Text as SvgText } from 'react-native-svg'
import { useTranslation, type YearReview } from '@lyftr/shared'
import { CARD_W, Card, Drawn } from '../progress/ShareCards'
import { SHARE_FONT } from '../share/fonts'
import { useTheme } from '../../theme/useTheme'
import { summaryOf } from './cards'
import { PEGS_H, pegShapes } from './pegs'

// The picture to send: the year in one look, drawn as SVG from the same pegs as the last page, so
// the web can turn the node into a PNG. No body weight is read here.

export const YEAR_CARD_H = 470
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
  const line = (text: string, x: number, y: number, size: number, font: string = SHARE_FONT.bold, max = INNER) => (
    <SvgText x={x} y={y} textAnchor={MIDDLE} fontFamily={font} fontSize={fit(text, max, size)} fill={colors.txPrimary}>{text}</SvgText>
  )
  return (
    <Card height={YEAR_CARD_H} title={name ? t('yearReview.summary.label', { name, year }) : year}>
      <G transform={`translate(${SIDE} 80)`}>
        <Drawn shapes={pegShapes(counts, INNER)} />
      </G>
      {trio.map((it, i) => (
        <G key={it.label}>
          {line(it.value, SIDE + (INNER / 3) * (i + 0.5), PEGS_H + 130, 28, SHARE_FONT.display, INNER / 3 - 6)}
          {line(it.label, SIDE + (INNER / 3) * (i + 0.5), PEGS_H + 150, 13, SHARE_FONT.semibold, INNER / 3 - 6)}
        </G>
      ))}
      {line(moved, CARD_W / 2, PEGS_H + 192, 17)}
      {most ? line(most, CARD_W / 2, PEGS_H + 216, 15) : null}
      {line(t('yearReview.footer'), CARD_W / 2, YEAR_CARD_H - 52, 12, SHARE_FONT.body)}
    </Card>
  )
}
