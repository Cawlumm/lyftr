import { memo } from 'react'
import { View, useWindowDimensions } from 'react-native'
import { formatDayInYear, formatNumber, useTranslation, weightShort, displayWeight, workoutDay, type ExerciseSummary, type Translate } from '@lyftr/shared'
import { AppText, COMPACT_MAX_FONT_SCALE } from '../../ui'
import { repsText, weightText } from './format'

interface Cell {
  key: string
  head: string
  /** Null: nothing yet. */
  value: string | null
  date: string
  isNew: boolean
}

type Dated = { started_at: string; tz_offset_minutes?: number }
const dayOf = (d: Dated | null | undefined) => (d ? formatDayInYear(workoutDay(d)) : '')

function useCells(summary: ExerciseSummary, unit: string): Cell[] {
  const { t } = useTranslation()
  if (summary.bodyweight) {
    const b = summary.bodyweight_records
    // The short word: a third of a small phone does not hold "repeticiones".
    const reps = (n: number) => (n === 1 ? repsText(n) : `${formatNumber(n, { decimals: 0 })} ${t('workouts.page.reps')}`)
    return [
      { key: 'best', head: t('exercises.history.records.bestSet'), best: b?.best_reps, fmt: reps },
      { key: 'total', head: t('exercises.history.records.mostTotal'), best: b?.best_total_reps, fmt: reps },
      {
        key: 'added',
        head: t('exercises.history.records.heaviestAdded'),
        best: b?.max_added,
        fmt: (lbs: number) => t('exercises.history.units.addedWeight', { value: formatNumber(displayWeight(lbs, unit)), unit: weightShort(unit) }),
      },
    ].map(({ key, head, best, fmt }) => ({
      key,
      head,
      value: best ? fmt(best.value) : null,
      date: dayOf(best),
      isNew: !!best?.is_new,
    }))
  }
  // A weight lifted for more reps was lifted for fewer too: each weight stands once, at its most reps.
  const records = (summary.records ?? []).filter((r, i, all) => r.weight == null || all[i + 1]?.weight !== r.weight)
  return records.map((r) => ({
    key: `r${r.reps}`,
    head: t('exercises.history.records.reps', { count: r.reps, amount: formatNumber(r.reps, { decimals: 0 }) }),
    value: r.weight != null ? weightText(r.weight, unit) : null,
    date: r.weight != null && r.started_at ? dayOf({ started_at: r.started_at, tz_offset_minutes: r.tz_offset_minutes }) : '',
    isNew: r.is_new && r.weight != null,
  }))
}

const spoken = (c: Cell, t: Translate) =>
  `${c.head}: ${c.value ?? t('exercises.history.records.notYet')}${c.date ? `, ${c.date}` : ''}${c.isNew ? `, ${t('exercises.history.records.newBadge')}` : ''}`

// With one of them there is no table to read across: it is a line.
function One({ cell }: { cell: Cell }) {
  const { t } = useTranslation()
  return (
    <View testID="record-line" accessible accessibilityLabel={spoken(cell, t)} className="min-h-[44px] flex-row flex-wrap items-baseline gap-x-2 py-2">
      <AppText variant="subheading" style={{ fontVariant: ['tabular-nums'] }}>{cell.value}</AppText>
      <AppText variant="body" color="secondary" className="min-w-0 flex-1">{[cell.head, cell.date].filter(Boolean).join(', ')}</AppText>
      {cell.isNew ? <AppText variant="caption" color="warning" className="font-sans-bold">{t('exercises.history.records.newBadge')}</AppText> : null}
    </View>
  )
}

// The heaviest for each number of reps (or the bodyweight bests), plain, four to a row. One from the
// latest workout stands on cream; one not set yet is a dash.
export const RecordsGrid = memo(function RecordsGrid({ summary, unit }: { summary: ExerciseSummary; unit: string }) {
  const { t } = useTranslation()
  const { fontScale, width } = useWindowDimensions()
  const cells = useCells(summary, unit)
  const known = cells.filter((c) => c.value !== null)
  const one = known.length === 1 ? known[0] : null
  const across = summary.bodyweight ? 3
    // Four to a row break the word for reps on the narrowest phones.
    : fontScale > COMPACT_MAX_FONT_SCALE || width < 360 ? 2 : 4
  const rows: Cell[][] = []
  for (let i = 0; i < cells.length; i += across) rows.push(cells.slice(i, i + across))
  return (
    <View className="gap-2">
      <AppText variant="heading" headingLevel={2}>{t(summary.bodyweight ? 'exercises.history.records.headingBw' : 'exercises.history.records.heading')}</AppText>
      {one ? <One cell={one} /> : <AppText variant="caption" color="muted" className="text-[13px]">{t(summary.bodyweight ? 'exercises.history.records.helpBw' : 'exercises.history.records.help')}</AppText>}
      {one ? null : <View>
        {rows.map((row) => (
          <View key={row[0].key} className="flex-row border-t border-surface-border">
            {row.map((c) => (
              <View
                key={c.key}
                accessible
                accessibilityLabel={spoken(c, t)}
                className={`min-w-0 flex-1 rounded-lg px-1 py-2 ${c.isNew ? 'bg-warning-500/10' : ''}`}
              >
                <AppText variant="subheading" color={c.value == null ? 'muted' : 'primary'} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ fontVariant: ['tabular-nums'] }}>
                  {c.value ?? '–'}
                </AppText>
                <AppText variant="caption" color="secondary" className="text-[12px]">{c.head}</AppText>
                {c.date ? <AppText variant="caption" color="muted" className="text-[11px]">{c.date}</AppText> : null}
                {c.isNew ? <AppText variant="caption" color="warning" className="font-sans-bold text-[11px]">{t('exercises.history.records.newBadge')}</AppText> : null}
              </View>
            ))}
            {Array.from({ length: across - row.length }, (_, i) => <View key={i} className="flex-1" />)}
          </View>
        ))}
      </View>}
    </View>
  )
})
