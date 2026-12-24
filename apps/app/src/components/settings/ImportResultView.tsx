import { Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { countParams, formatDay, useTranslation, warningLine, type ImportResult, type ResultSummary } from '@lyftr/shared'
import { AppText, MonthBars, TOUCH_MIN } from '../ui'
import { ChevronRight } from '../ui/icons'
import { interactive, PRESS } from '../ui/interaction'
import { linkProps } from '../ui/link'
import { monthsLabel } from './ImportSummaryCard'
import { useTheme } from '../../theme/useTheme'
import { OBJECT_IMAGES } from '../ui/objects/images'
import { DoneState } from './DoneState'

function TopRow({ item, peak, first }: { item: ResultSummary['top'][number]; peak: number; first: boolean }) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const href = item.id !== undefined ? `/workouts/exercise/${item.id}` : null
  const body = (
    <View className="min-w-0 flex-1 gap-1.5">
      <View className="flex-row items-baseline justify-between gap-3">
        <AppText variant="bodySemibold" className="min-w-0 flex-1" numberOfLines={1}>{item.name}</AppText>
        <AppText variant="caption" color="secondary">{t('settings.data.import.result.top.sets', countParams(item.sets))}</AppText>
      </View>
      <View className="h-1.5 overflow-hidden rounded-full bg-surface-muted" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View className="h-full rounded-full bg-brand-600" style={{ width: `${Math.max(2, Math.round((item.sets / peak) * 100))}%` }} />
      </View>
    </View>
  )
  const border = first ? '' : 'border-t border-surface-border'
  if (href === null) return <View className={`flex-row py-3 ${border}`}>{body}</View>
  return (
    <Pressable
      {...linkProps(href, () => router.push(href as never))}
      style={{ minHeight: TOUCH_MIN }}
      className={`flex-row items-center gap-3 py-3 ${PRESS.row} ${border} ${interactive('hover:bg-surface-muted', { inset: true })}`}
    >
      {body}
      <ChevronRight size={18} color={colors.txMuted} />
    </Pressable>
  )
}

// What the import did: the count in, what was already here or is new, the months, the exercises it logged most (each a link to its history), and the notes.
export function ImportResultView({ result, summary }: { result: ImportResult; summary: ResultSummary | null }) {
  const { t } = useTranslation()
  const warnings = result.warnings ?? []
  const months = summary?.months ?? []
  const range = summary?.first_date
    ? t('settings.data.import.summary.range', { from: formatDay(summary.first_date, 'monthDayYear'), to: formatDay(summary.last_date, 'monthDayYear') })
    : null
  const top = summary?.top ?? []
  const peak = Math.max(1, ...top.map((x) => x.sets))
  return (
    <View className="gap-5">
      <DoneState picture={OBJECT_IMAGES.plates!} title={t('settings.data.import.result.heading', countParams(result.imported))}>
        {range ? <AppText variant="caption" color="secondary">{range}</AppText> : null}
        {result.skipped_duplicates > 0 || result.created_exercises > 0 ? (
          <AppText variant="body" color="secondary" className="text-center">
            {[
              result.skipped_duplicates > 0 ? t('settings.data.import.result.skipped', countParams(result.skipped_duplicates)) : '',
              result.created_exercises > 0 ? t('settings.data.import.result.created', countParams(result.created_exercises)) : '',
            ].filter(Boolean).join(' ')}
          </AppText>
        ) : null}
      </DoneState>
      {months.length >= 2 ? <MonthBars months={months.map((m) => ({ month: m.month, amount: m.workouts }))} label={monthsLabel(months, t, true)} /> : null}

      {top.length > 0 ? (
        <View className="gap-2">
          <AppText variant="subheading" headingLevel={2}>{t('settings.data.import.result.top.title')}</AppText>
          <View>
            {top.map((x, i) => <TopRow key={x.id !== undefined ? `id:${x.id}` : `name:${x.name}`} item={x} peak={peak} first={i === 0} />)}
          </View>
        </View>
      ) : null}

      {warnings.length > 0 ? (
        <View className="gap-1.5">
          <AppText variant="subheading">{t('settings.data.import.notes.title')}</AppText>
          {warnings.map((w, i) => (
            <AppText key={`${w.code}-${w.detail ?? ''}-${i}`} variant="caption" color="muted">{warningLine(w, t)}</AppText>
          ))}
        </View>
      ) : null}
    </View>
  )
}
