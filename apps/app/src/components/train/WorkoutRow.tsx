import { memo } from 'react'
import { Platform, Pressable, View } from 'react-native'
import {
  formatDay, formatNumber, formatSet, shortExerciseName, useTranslation, type HistoryRow,
} from '@lyftr/shared'
import { AppText, IconButton, interactive, linkProps, UploadStatusIcon, type UploadStatusKind } from '../ui'
import { Award, MoreHorizontal } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'
import { useDistanceUnit } from '../../lib/useUnitKnown'
import { WorkoutActions } from './WorkoutActions'

/** The exercises a row names; the rest are counted. */
const SHOWN = 3

const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true }

const asButton = (onPress: () => void) => ({ onPress, accessibilityRole: 'button' as const })

export interface WorkoutRowProps {
  row: HistoryRow
  /** The day in words, as this list says it. */
  when: string
  unit: string
  /** Opens the workout's page. */
  href?: string
  onPress: () => void
  /** A workout still on the phone: what is said about it, and its menu. */
  status?: { label: string; optionsLabel: string; kind: UploadStatusKind }
  /** Given where a row offers edit and delete on itself (a mouse's hover). */
  onDeleted?: () => void
}

// One workout: its name and day, then each exercise with its best set, as that set was.
export const WorkoutRow = memo(function WorkoutRow({ row, when, unit, href, onPress, status, onDeleted }: WorkoutRowProps) {
  const { t } = useTranslation()
  const { accent } = useTheme()
  const distanceUnit = useDistanceUnit()
  const minutes = Math.round(row.duration / 60)
  const length = minutes > 0 ? t('history.min', { n: formatNumber(minutes, { decimals: 0 }) }) : ''
  const bests = row.bests.length
  const shown = row.lifts.slice(0, SHOWN).map((l) => ({
    id: l.exercise_id, name: shortExerciseName(l.name), best: formatSet(l.best, { unit, distanceUnit, t: t as never }),
  }))
  const more = row.lifts.length - shown.length
  // A server that names no sets: how many there were.
  const sets = shown.length ? 0 : [...row.exercises, ...row.holds].reduce((n, e) => n + e.sets, 0)
  const moreWords = more > 0 ? t('history.more', { count: more }) : sets ? t('common.count.sets', { count: sets }) : ''
  const label = [
    row.name, formatDay(row.day, 'weekdayMonthDayLong'), length,
    ...shown.map((l) => `${l.name} ${l.best}`), moreWords,
    bests ? t('history.bests', { count: bests }) : '',
    status?.label ?? '',
  ].filter(Boolean).join(', ')
  return (
    <View className="group">
      <Pressable
        {...(href ? linkProps(href, onPress) : asButton(onPress))}
        accessibilityLabel={label}
        testID="wall-bar"
        className={`min-h-[56px] pb-3 active:opacity-70 ${interactive('hover:opacity-85', { inset: true })}`}
      >
        <View {...HIDDEN} style={{ pointerEvents: 'none' }}>
          <View className="flex-row flex-wrap items-baseline gap-x-2" style={{ paddingRight: status ? 44 : 0 }}>
            <AppText variant="subheading" className="shrink text-[16.5px] leading-[21px]">{row.name}</AppText>
            <AppText variant="caption" color="secondary" className="min-w-0 grow text-[14px]">{[when, length].filter(Boolean).join(', ')}</AppText>
            {bests ? (
              <View className="flex-row items-center gap-1">
                <Award size={15} color={accent} />
                <AppText variant="bodySemibold" className="text-[13.5px]" style={{ color: accent }}>{t('history.bests', { count: bests })}</AppText>
              </View>
            ) : null}
          </View>
          {status ? (
            <View className="flex-row items-center gap-1.5">
              <UploadStatusIcon kind={status.kind} />
              <AppText variant="bodySemibold" color={status.kind === 'rejected' ? 'error' : 'secondary'} className="text-[13.5px]">{status.label}</AppText>
            </View>
          ) : null}
          {shown.map((l) => (
            <View key={l.id} className="flex-row items-baseline gap-3">
              <AppText variant="body" color="secondary" numberOfLines={1} className="min-w-0 flex-1">{l.name}</AppText>
              <AppText variant="bodySemibold">{l.best}</AppText>
            </View>
          ))}
          {moreWords ? <AppText variant="caption" color="secondary">{moreWords}</AppText> : null}
        </View>
      </Pressable>
      {status ? (
        <View style={{ position: 'absolute', right: -8, top: -10 }}>
          <IconButton icon={MoreHorizontal} label={status.optionsLabel} variant="ghost" size="sm" onPress={onPress} />
        </View>
      ) : null}
      {onDeleted && Platform.OS === 'web' ? <WorkoutActions id={row.id} name={row.name} onDeleted={onDeleted} /> : null}
    </View>
  )
})
