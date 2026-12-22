import { memo } from 'react'
import { Image, Platform, Pressable, View } from 'react-native'
import {
  formatDay, formatDistance, formatNumber, secondsToDurationDigits, useTranslation, type HistoryRow,
} from '@lyftr/shared'
import { AppText, IconButton, interactive, linkProps, UploadStatusIcon, type UploadStatusKind } from '../ui'
import { Award, MoreVertical } from '../ui/icons'
import { OBJECT_IMAGES } from '../ui/objects/images'
import { Shapes } from '../progress/Shapes'
import { SLEEVE_H, sleeveShapes } from '../progress/liftLayout'
import { useTheme } from '../../theme/useTheme'
import { WorkoutActions } from './WorkoutActions'
import { clock } from './words'

const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true }

const asButton = (onPress: () => void) => ({ onPress, accessibilityRole: 'button' as const })

export interface WallBarProps {
  row: HistoryRow
  /** The day in words, as this list says it. */
  when: string
  unit: string
  /** The column's width, which the bar is never wider than. */
  width: number
  /** How far left of the column the bar comes in: the page's padding, or 0. */
  bleed?: number
  /** Opens the workout's page. */
  href?: string
  onPress: () => void
  /** A workout still on the phone: what is said about it, and its menu. */
  status?: { label: string; optionsLabel: string; kind: UploadStatusKind }
  /** Given where a row offers edit and delete on itself (a mouse's hover). */
  onDeleted?: () => void
}

// One workout as a loaded bar: a plate for a set, a colour for an exercise. A run and a hold are
// written out as what they are.
export const WallBar = memo(function WallBar({ row, when, unit, width, bleed = 0, href, onPress, status, onDeleted }: WallBarProps) {
  const { t } = useTranslation()
  const { accent, isDark } = useTheme()
  const minutes = Math.round(row.duration / 60)
  const length = minutes > 0 ? t('history.min', { n: formatNumber(minutes, { decimals: 0 }) }) : ''
  const sets = row.exercises.reduce((n, e) => n + e.sets, 0)
  const holds = row.holds.reduce((n, e) => n + e.sets, 0)
  const bests = row.bests.length
  const distance = row.cardio_meters ? formatDistance(row.cardio_meters, unit) : ''
  const time = row.cardio_seconds ? clock(secondsToDurationDigits(row.cardio_seconds)) : ''
  const label = [
    row.name, formatDay(row.day, 'weekdayMonthDayLong'), length,
    sets ? t('common.count.sets', { count: sets }) : '',
    holds ? t('history.holds', { count: holds }) : '',
    distance, time,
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
          <View className="flex-row flex-wrap items-baseline gap-x-2" style={{ paddingRight: status || onDeleted ? 44 : 0 }}>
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
          {sets ? (
            <View style={{ height: SLEEVE_H + 4, marginTop: 2 }}>
              <Shapes shapes={sleeveShapes(row.exercises.map((e) => e.sets), width, bleed ? 90 : 60, -bleed)} />
            </View>
          ) : null}
          {distance || time ? (
            <View className="mt-1 flex-row items-center gap-2">
              <Image source={OBJECT_IMAGES.shoe} style={{ width: 46, height: 46, opacity: isDark ? 0.95 : 1 }} resizeMode="contain" />
              {distance ? <AppText variant="numeric" className="text-[21px] leading-[26px]">{distance}</AppText> : null}
              <AppText variant="body" color="secondary">{time}</AppText>
            </View>
          ) : null}
          {holds ? (
            <View className="mt-1 flex-row items-center gap-2">
              <Image source={OBJECT_IMAGES.bodyweight} style={{ width: 40, height: 40 }} resizeMode="contain" />
              <AppText variant="bodySemibold">{t('history.holds', { count: holds })}</AppText>
            </View>
          ) : null}
        </View>
      </Pressable>
      {status ? (
        <View style={{ position: 'absolute', right: -8, top: -10 }}>
          <IconButton icon={MoreVertical} label={status.optionsLabel} variant="ghost" size="sm" onPress={onPress} />
        </View>
      ) : null}
      {onDeleted && Platform.OS === 'web' ? <WorkoutActions id={row.id} name={row.name} onDeleted={onDeleted} /> : null}
    </View>
  )
})
