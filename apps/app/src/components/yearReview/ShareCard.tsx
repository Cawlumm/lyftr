import type { ReactNode } from 'react'
import Svg, { G, Path, Rect, Text as SvgText } from 'react-native-svg'
import {
  busiestMonth, countsReps, favouriteWeekday, formatDate, formatNumber, lbsToDisplay, muscleChipLabel, timeOfDay, usualHour, useTranslation,
  volumeComparison, weightShort, displayVolume,
} from '@lyftr/shared'
import { SHARE_FONT } from '../share/fonts'
import type { CardKind, ShareCardProps } from './types'

// Everything here is SVG with an explicit font on every Text and no external image, so the web
// serializer can turn the rendered node into a PNG without the canvas being tainted.
const W = 1080
const H = 1920
const INK = '#0f172a'
const BODY = '#475569'
const MUTED = '#64748b'
const BRAND = '#0e7490'
const LINE = '#e2e8f0'
const SHADE = ['#f1f5f9', '#b0f1fe', '#38d8fb', '#0099b8', '#005c72']
const LEFT = 132
const INNER = 816

export const CARD_LABEL_KEY = {
  hello: 'yearReview.title',
  howOften: 'yearReview.howOften.label',
  total: 'yearReview.total.label',
  top: 'yearReview.top.label',
  records: 'yearReview.records.label',
  rhythm: 'yearReview.rhythm.label',
  summary: 'yearReview.summary.title',
} as const satisfies Record<CardKind, string>

interface TProps {
  x: number
  y: number
  size: number
  weight?: '400' | '600' | '700'
  fill?: string
  textAnchor?: 'start' | 'middle' | 'end'
  spacing?: number
  children: ReactNode
}

// The large bold figures and headlines are in the display face.
const DISPLAY_FROM = 56
const faceOf = (size: number, weight: '400' | '600' | '700') =>
  weight === '400' ? SHARE_FONT.body : weight === '600' ? SHARE_FONT.semibold : size >= DISPLAY_FROM ? SHARE_FONT.display : SHARE_FONT.bold

function T({ x, y, size, weight = '400', fill = INK, textAnchor = 'start', spacing, children }: TProps) {
  return (
    <SvgText
      x={x} y={y} fontFamily={faceOf(size, weight)} fontSize={size} fill={fill} textAnchor={textAnchor}
      letterSpacing={spacing}
    >
      {children}
    </SvgText>
  )
}

// A font size that keeps `text` inside `max` px (the type averages ~0.58em a character).
// Width in ems, by code point: CJK, Hangul, fullwidth forms and emoji are about one em wide,
// everything else about 0.58. Counting UTF-16 units instead split emoji into broken glyphs and
// let a Japanese name run off the image.
const WIDE = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6\u{20000}-\u{3FFFD}]/u
// Colour emoji draw a little wider than an em.
const EMOJI = /[\u{1F000}-\u{1FAFF}]/u
const LATIN_EM = 0.58
const charEm = (c: string) => (EMOJI.test(c) ? 1.2 : WIDE.test(c) ? 1 : LATIN_EM)
const ems = (text: string) => [...text].reduce((w, c) => w + charEm(c), 0)

const fit = (text: string, max: number, base: number) => Math.min(base, Math.floor(max / Math.max(ems(text), LATIN_EM)))

// Cut to the width of `n` Latin characters, on a code-point boundary.
const clip = (s: string, n: number) => {
  const budget = n * LATIN_EM
  if (ems(s) <= budget) return s
  let out = ''
  let w = charEm('…')
  for (const c of s) {
    if (w + charEm(c) > budget) break
    out += c
    w += charEm(c)
  }
  return `${out}…`
}

// Lines no wider than `maxChars` Latin characters. A word wider than a line (a name in a
// script without spaces) is broken between characters rather than left to run off.
function wrap(text: string, maxChars: number): string[] {
  const budget = maxChars * LATIN_EM
  const lines: string[] = []
  let cur = ''
  const push = (word: string) => {
    if (!cur) cur = word
    else if (ems(cur) + LATIN_EM + ems(word) > budget) {
      lines.push(cur)
      cur = word
    } else cur = `${cur} ${word}`
  }
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (ems(word) <= budget) {
      push(word)
      continue
    }
    let piece = ''
    for (const c of word) {
      if (piece && ems(piece) + charEm(c) > budget) {
        push(piece)
        piece = ''
      }
      piece += c
    }
    if (piece) push(piece)
  }
  if (cur) lines.push(cur)
  return lines
}

const level = (n: number, max: number) => (n <= 0 || max <= 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((n / max) * 4))))

// Barbell mark from the app's wireframe (24px grid), scaled.
function Mark({ x, y, size }: { x: number; y: number; size: number }) {
  const s = size / 24
  return (
    <G>
      <Rect x={x} y={y} width={size} height={size} rx={size * 0.28} fill="#00b8d9" />
      <G transform={`translate(${x} ${y}) scale(${s})`} stroke="#ffffff" strokeWidth={2.5} strokeLinecap="round" fill="none">
        <Path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12" />
      </G>
    </G>
  )
}

function Label({ y, children }: { y: number; children: string }) {
  return <T x={LEFT} y={y} size={34} weight="700" fill={MUTED} spacing={4}>{children.toUpperCase()}</T>
}

const fmt = (n: number, decimals = 0) => formatNumber(n, { decimals, grouped: true })

export function ShareCard({ kind, review, name, weightUnit }: ShareCardProps) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const unit = weightShort(weightUnit)
  const who = name ? clip(name, 18) : null
  const year = review.year

  // Same reading as the screen: whole hours, one decimal under ten.
  const hm = (seconds: number) => {
    const h = seconds / 3600
    return t('yearReview.hoursValue', { value: formatNumber(h, { decimals: h < 10 ? 1 : 0, grouped: true }) })
  }
  const weekdayName = (i: number) => new Intl.DateTimeFormat(lang, { weekday: 'short' }).format(new Date(2024, 0, 1 + i))
  const monthName = (i: number, style: 'narrow' | 'long') => new Intl.DateTimeFormat(lang, { month: style }).format(new Date(2024, i, 1))
  const narrowMonths = Array.from({ length: 12 }, (_, i) => monthName(i, 'narrow'))
  const lifted = fmt(displayVolume(review.volume_lbs, weightUnit))

  const body = (() => {
    switch (kind) {
      case 'hello': {
        const title = who ? t('yearReview.hello.title', { year, name: who }) : t('yearReview.hello.titleNoName', { year })
        const titleLines = wrap(title, 14).slice(0, 4)
        return (
          <G>
            <Rect x={LEFT} y={560} width={200} height={200} rx={60} fill="#ecfeff" />
            <G transform={`translate(${LEFT + 52} ${612}) scale(4.5)`} stroke={BRAND} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none">
              <Path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" />
            </G>
            {titleLines.map((l, i) => <T key={`t${i}`} x={LEFT} y={900 + i * 112} size={100} weight="700">{l}</T>)}
            {wrap(t('yearReview.hello.shareBody'), 36).map((l, i) => <T key={`b${i}`} x={LEFT} y={900 + titleLines.length * 112 + 60 + i * 60} size={40} fill={BODY}>{l}</T>)}
          </G>
        )
      }
      case 'howOften': {
        const wk = review.weeks ?? []
        const max = Math.max(0, ...wk)
        const headline = t('yearReview.howOften.workouts', { count: review.workouts, value: fmt(review.workouts) })
        const time = t('yearReview.howOften.time', { value: hm(review.duration_seconds) })
        const streak = t('yearReview.howOften.streak', { count: review.best_week_streak })
        return (
          <G>
            <Label y={340}>{t('yearReview.howOften.label')}</Label>
            <T x={LEFT} y={500} size={fit(headline, INNER, 120)} weight="700" fill={BRAND}>{headline}</T>
            {[time, streak].map((s, i) => (
              <G key={i}>
                <Rect x={LEFT + i * 416} y={560} width={400} height={130} rx={28} fill="#ffffff" stroke={LINE} strokeWidth={3} />
                <T x={LEFT + i * 416 + 28} y={640} size={fit(s, 344, 34)} weight="600" fill={INK}>{s}</T>
              </G>
            ))}
            <T x={LEFT} y={790} size={32} weight="600" fill={MUTED}>{t('yearReview.howOften.weeksCaption')}</T>
            {wk.map((n, i) => (
              <Rect
                key={i} x={LEFT + (i % 13) * 63} y={830 + Math.floor(i / 13) * 63} width={52} height={52} rx={10}
                fill={SHADE[level(n, max)]}
              />
            ))}
            <T x={LEFT} y={1250} size={30} fill={MUTED}>{t('yearReview.howOften.legend')}</T>
          </G>
        )
      }
      case 'total': {
        if (countsReps(review)) {
          const reps = t('yearReview.total.reps', { count: review.reps, value: fmt(review.reps) })
          return (
            <G>
              <Label y={340}>{t('yearReview.total.repsLabel')}</Label>
              <T x={LEFT} y={500} size={fit(reps, INNER, 120)} weight="700" fill={BRAND}>{reps}</T>
            </G>
          )
        }
        const big = `${lifted} ${unit}`
        const cmp = volumeComparison(review.volume_lbs)
        const months = review.months ?? []
        const maxV = Math.max(0, ...months.map((m) => m.volume_lbs))
        return (
          <G>
            <Label y={340}>{t('yearReview.total.label')}</Label>
            <T x={LEFT} y={500} size={fit(big, INNER, 120)} weight="700" fill={BRAND}>{big}</T>
            {cmp
              ? wrap(t('yearReview.total.compareLead', { object: t(`yearReview.total.compare.${cmp.key}`, { count: cmp.count }) }), 34)
                .map((l, i) => <T key={i} x={LEFT} y={600 + i * 52} size={40} fill={BODY}>{l}</T>)
              : null}
            <T x={LEFT} y={860} size={32} weight="600" fill={MUTED}>{t('yearReview.total.byMonth')}</T>
            {months.map((m, i) => {
              const h = maxV > 0 ? Math.max(8, Math.round((m.volume_lbs / maxV) * 520)) : 8
              const peak = maxV > 0 && m.volume_lbs === maxV
              return (
                <G key={i}>
                  <Rect x={LEFT + i * 68} y={1480 - h} width={52} height={h} rx={10} fill={peak ? BRAND : '#7ae7fd'} />
                  <T x={LEFT + i * 68 + 26} y={1540} size={30} fill={MUTED} textAnchor="middle">{narrowMonths[i]}</T>
                </G>
              )
            })}
          </G>
        )
      }
      case 'top': {
        const lifts = (review.top_exercises ?? []).slice(0, 5)
        const muscles = (review.muscles ?? []).slice(0, 5)
        const total = (review.muscles ?? []).reduce((s, m) => s + m.sets, 0)
        const maxSets = Math.max(0, ...muscles.map((m) => m.sets))
        return (
          <G>
            <Label y={340}>{t('yearReview.top.label')}</Label>
            {lifts.map((l, i) => {
              const n = t('yearReview.top.workouts', { count: l.workouts, value: fmt(l.workouts) })
              return (
                <G key={i}>
                  <Rect x={LEFT} y={400 + i * 112} width={72} height={72} rx={22} fill="#ecfeff" />
                  <T x={LEFT + 36} y={450 + i * 112} size={36} weight="700" fill={BRAND} textAnchor="middle">{String(i + 1)}</T>
                  <T x={LEFT + 100} y={430 + i * 112} size={fit(clip(l.name, 24), 470, 42)} weight="600">{clip(l.name, 24)}</T>
                  <T x={LEFT + INNER} y={448 + i * 112} size={32} fill={MUTED} textAnchor="end">{n}</T>
                </G>
              )
            })}
            <T x={LEFT} y={1010} size={32} weight="600" fill={MUTED}>{t('yearReview.top.muscles')}</T>
            {muscles.map((m, i) => (
              <G key={i}>
                <T x={LEFT} y={1090 + i * 96} size={36} fill={INK}>{clip(muscleChipLabel(m.muscle), 14)}</T>
                <Rect x={LEFT + 280} y={1060 + i * 96} width={Math.max(12, Math.round((m.sets / Math.max(maxSets, 1)) * 400))} height={40} rx={20} fill={i === 0 ? BRAND : '#38d8fb'} />
                <T x={LEFT + INNER} y={1090 + i * 96} size={34} weight="600" fill={BODY} textAnchor="end">
                  {`${formatNumber(total > 0 ? (m.sets / total) * 100 : 0, { decimals: 0 })}%`}
                </T>
              </G>
            ))}
          </G>
        )
      }
      case 'records': {
        const top = review.records?.top ?? []
        const count = review.records?.count ?? 0
        const headline = t('yearReview.records.count', { count, value: fmt(count) })
        return (
          <G>
            <Label y={340}>{t('yearReview.records.label')}</Label>
            {count > 0 ? (
              <T x={LEFT} y={500} size={fit(headline, INNER, 120)} weight="700" fill={BRAND}>{headline}</T>
            ) : (
              wrap(t('yearReview.records.none'), 30).map((l, i) => <T key={i} x={LEFT} y={500 + i * 64} size={48} weight="600">{l}</T>)
            )}
            {top.slice(0, 3).map((r, i) => {
              const range = `${formatNumber(lbsToDisplay(r.before_lbs, weightUnit), { decimals: 1, grouped: true })} → ${formatNumber(lbsToDisplay(r.best_lbs, weightUnit), { decimals: 1, grouped: true })} ${unit}`
              const gain = `+${formatNumber(lbsToDisplay(r.gain_lbs, weightUnit), { decimals: 1, grouped: true })} ${unit}`
              return (
                <G key={i}>
                  <Rect x={LEFT} y={640 + i * 240} width={INNER} height={208} rx={32} fill="#ffffff" stroke={LINE} strokeWidth={3} />
                  <T x={LEFT + 40} y={720 + i * 240} size={fit(clip(r.name, 22), 520, 46)} weight="700">{clip(r.name, 22)}</T>
                  <T x={LEFT + 40} y={790 + i * 240} size={fit(range, 520, 38)} fill={BODY}>{range}</T>
                  <T x={LEFT + INNER - 40} y={780 + i * 240} size={fit(gain, 240, 56)} weight="700" fill={BRAND} textAnchor="end">{gain}</T>
                </G>
              )
            })}
          </G>
        )
      }
      case 'rhythm': {
        const tod = timeOfDay(review.hours ?? [])
        const hours = review.hours ?? []
        const hourText = formatDate(new Date(2024, 0, 1, usualHour(hours) ?? 0), 'time')
        const days = review.weekdays ?? []
        const maxD = Math.max(0, ...days)
        const fav = favouriteWeekday(days)
        const busy = busiestMonth(review.months ?? [])
        return (
          <G>
            <Label y={340}>{t('yearReview.rhythm.label')}</Label>
            {tod ? (
              <G>
                <T x={LEFT} y={490} size={fit(t(`yearReview.rhythm.${tod}`), INNER, 100)} weight="700" fill={BRAND}>{t(`yearReview.rhythm.${tod}`)}</T>
                {wrap(t('yearReview.rhythm.usual', { time: hourText }), 34).map((l, i) => <T key={i} x={LEFT} y={570 + i * 52} size={40} fill={BODY}>{l}</T>)}
              </G>
            ) : null}
            <T x={LEFT} y={760} size={32} weight="600" fill={MUTED}>{t('yearReview.rhythm.byWeekday')}</T>
            {days.map((n, i) => (
              <G key={i}>
                <T x={LEFT} y={850 + i * 100} size={36} fill={INK}>{weekdayName(i)}</T>
                <Rect x={LEFT + 150} y={820 + i * 100} width={Math.max(16, Math.round((maxD > 0 ? n / maxD : 0) * 520))} height={40} rx={20} fill={i === fav ? BRAND : '#38d8fb'} />
                <T x={LEFT + INNER} y={850 + i * 100} size={34} weight="600" fill={BODY} textAnchor="end">{fmt(n)}</T>
              </G>
            ))}
            {busy !== null ? <T x={LEFT} y={1620} size={fit(t('yearReview.rhythm.busiest', { month: monthName(busy, 'long') }), INNER, 40)} fill={BODY}>{t('yearReview.rhythm.busiest', { month: monthName(busy, 'long') })}</T> : null}
          </G>
        )
      }
      case 'summary': {
        const fav = review.top_exercises?.[0]
        const tiles = [
          t('yearReview.summary.workouts', { count: review.workouts, value: fmt(review.workouts) }),
          countsReps(review)
            ? t('yearReview.summary.reps', { count: review.reps, value: fmt(review.reps) })
            : t('yearReview.summary.lifted', { value: `${lifted} ${unit}` }),
          t('yearReview.summary.records', { count: review.records?.count ?? 0, value: fmt(review.records?.count ?? 0) }),
          t('yearReview.summary.training', { value: hm(review.duration_seconds) }),
        ]
        return (
          <G>
            <T x={LEFT} y={360} size={44} weight="600" fill={MUTED}>{who ? t('yearReview.summary.label', { name: who, year }) : String(year)}</T>
            <T x={LEFT} y={480} size={96} weight="700" fill={BRAND}>{t('yearReview.summary.title')}</T>
            {tiles.map((s, i) => (
              <G key={i}>
                <Rect x={LEFT + (i % 2) * 416} y={580 + Math.floor(i / 2) * 230} width={400} height={206} rx={32} fill="#ffffff" stroke={LINE} strokeWidth={3} />
                <T x={LEFT + (i % 2) * 416 + 32} y={700 + Math.floor(i / 2) * 230} size={fit(s, 336, 44)} weight="700">{s}</T>
              </G>
            ))}
            {fav ? (
              <G>
                <T x={LEFT} y={1150} size={32} weight="600" fill={MUTED}>{t('yearReview.summary.favourite')}</T>
                <T x={LEFT} y={1230} size={fit(clip(fav.name, 26), INNER, 56)} weight="700">{clip(fav.name, 26)}</T>
                <T x={LEFT} y={1300} size={38} fill={BODY}>{t('yearReview.top.workouts', { count: fav.workouts, value: fmt(fav.workouts) })}</T>
              </G>
            ) : null}
          </G>
        )
      }
    }
  })()

  return (
    <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`}>
      <Rect x={0} y={0} width={W} height={H} fill="#f6f8fa" />
      <Rect x={60} y={60} width={960} height={1700} rx={56} fill="#ffffff" stroke={LINE} strokeWidth={3} />
      <Mark x={LEFT} y={130} size={72} />
      <T x={LEFT + 96} y={182} size={42} weight="700">{`${year} · ${t('yearReview.title')}`}</T>
      {body}
      <T x={W / 2} y={1850} size={32} fill={MUTED} textAnchor="middle">{t('yearReview.footer')}</T>
    </Svg>
  )
}
