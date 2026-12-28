import { View, useWindowDimensions } from 'react-native'
import { formatDayInYear, formatNumber, useTranslation, weightShort, displayWeight, workoutDay, type ExerciseSummary } from '@lyftr/shared'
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
    return [
      { key: 'best', head: t('exercises.history.records.bestSet'), best: b?.best_reps, fmt: repsText },
      { key: 'total', head: t('exercises.history.records.mostTotal'), best: b?.best_total_reps, fmt: repsText },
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

// The heaviest for each number of reps (or the bodyweight bests), plain, four to a row. One from the
// latest workout stands on cream; one not set yet is a dash.
export function RecordsGrid({ summary, unit }: { summary: ExerciseSummary; unit: string }) {
  const { t } = useTranslation()
  const { fontScale } = useWindowDimensions()
  const cells = useCells(summary, unit)
  const across = summary.bodyweight ? 3 : fontScale > COMPACT_MAX_FONT_SCALE ? 2 : 4
  const rows: Cell[][] = []
  for (let i = 0; i < cells.length; i += across) rows.push(cells.slice(i, i + across))
  return (
    <View className="gap-2">
      <AppText variant="heading" headingLevel={2}>{t(summary.bodyweight ? 'exercises.history.records.headingBw' : 'exercises.history.records.heading')}</AppText>
      <AppText variant="caption" color="muted" className="text-[13px]">{t(summary.bodyweight ? 'exercises.history.records.helpBw' : 'exercises.history.records.help')}</AppText>
      <View>
        {rows.map((row) => (
          <View key={row[0].key} className="flex-row border-t border-surface-border">
            {row.map((c) => (
              <View
                key={c.key}
                accessible
                accessibilityLabel={`${c.head}: ${c.value ?? t('exercises.history.records.notYet')}${c.date ? `, ${c.date}` : ''}${c.isNew ? `, ${t('exercises.history.records.newBadge')}` : ''}`}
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
      </View>
    </View>
  )
}
