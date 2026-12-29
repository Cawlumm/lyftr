import { useCallback, useState } from 'react'
import { Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import {
  foodOverTime, formatDay, todayStr, uiMessage, useTranslation,
  type FoodHistoryPoint, type FoodRange, type UiMessage,
} from '@lyftr/shared'
import { AppText, Button, ErrorState, interactive, PageHeader, Screen, scrollBleed, SegmentedControl, Skeleton } from '../ui'
import { useTabBarInset } from '../shell/barLayout'
import { client } from '../../lib/lyftr'
import { dayRange } from '../../lib/dayRange'
import { haptic } from '../../lib/haptics'
import { DayBowl, rimOf } from './DayBowl'
import { Jar } from './Jar'
import { TargetLine, TargetMark } from './TargetMark'
import { useTargets } from './useTargets'
import { whole } from './words'

const RANGES: readonly FoodRange[] = ['weeks', 'month', 'quarter']
// The longest range, asked for once: changing the range asks nothing.
const HISTORY_DAYS = 91
const BOARD = '#3D58A6'
const JARS = [{ macro: 'protein', target: 'protein_target' }, { macro: 'carbs', target: 'carb_target' }, { macro: 'fat', target: 'fat_target' }] as const

// Food over time: a bowl for each day (or week), filled to what was eaten, and the macros in jars.
export function FoodOverTime() {
  const { t } = useTranslation()
  const barInset = useTabBarInset()
  const { width } = useWindowDimensions()
  const goals = useTargets()
  const [points, setPoints] = useState<FoodHistoryPoint[] | null>(null)
  const [error, setError] = useState<UiMessage | null>(null)
  const [range, setRange] = useState<FoodRange>('weeks')
  const [picked, setPicked] = useState<string | null>(null)

  const load = useCallback(() => {
    setError(null)
    client.foodAPI.history(HISTORY_DAYS)
      .then((list) => {
        if (!Array.isArray(list)) throw new Error('unreadable')
        setPoints(list)
      })
      .catch((err) => setError({ key: 'errors.unknown', cause: err }))
  }, [])
  useFocusEffect(useCallback(() => { load() }, [load]))

  const today = todayStr()
  const target = goals.calories
  const { bowls, average } = foodOverTime(points ?? [], today, range)
  // With no target the fullest bowl shown is the full one, so the days still compare.
  const full = target ?? Math.max(0, ...bowls.map((b) => b.kcal ?? 0))
  const byWeek = range !== 'weeks'
  const chosen = bowls.find((b) => b.from === picked) ?? bowls[bowls.length - 1]
  const columns = Math.min(7, bowls.length)
  const cell = { width: `${100 / columns}%` } as const
  const bowlWidth = columns < 7 ? 64 : width < 380 ? 40 : 46
  const rows = Array.from({ length: Math.ceil(bowls.length / columns) }, (_, i) => bowls.slice(i * columns, i * columns + columns))
  const label = (from: string) => (byWeek ? (columns < 7 ? formatDay(from, 'monthDay') : String(Number(from.slice(8)))) : formatDay(from, 'weekdayNarrow').toUpperCase())
  const marked = (b: typeof chosen) => (byWeek ? b === chosen : b.from === today)
  const open = (b: typeof chosen) => {
    if (byWeek) { haptic.select(); setPicked(b.from) } else router.dismissTo(`/nutrition?date=${b.from}`)
  }
  const said = (b: typeof chosen) => [
    byWeek ? t('food.over.weekOf', { day: formatDay(b.from, 'monthDayLong') }) : formatDay(b.from, 'monthDayLong'),
    b.kcal == null ? t('food.over.nothing') : t('food.over.kcal', { kcal: whole(b.kcal) }),
  ].join(', ')

  return (
    <Screen maxWidth={Platform.OS === 'web' ? 'medium' : undefined} tallSky>
      <ScrollView style={scrollBleed} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 + barInset }}>
        <PageHeader
          back={{ onPress: () => (router.canGoBack() ? router.back() : router.replace('/nutrition')), label: t('common.goBack') }}
          title={points ? (average ? t('food.over.title', { kcal: whole(average.kcal) }) : t('food.over.empty')) : undefined}
          subtitle={points ? [
            target === undefined ? '' : t(byWeek ? 'food.over.hintWeek' : 'food.over.hint', { kcal: whole(target) }),
            byWeek ? '' : t('food.over.tapDay'),
          ].filter(Boolean).join(' ') || undefined : undefined}
        />
        {points == null ? (
          error ? <ErrorState size="page" title={t('food.over.failed')} message={uiMessage(error)} onRetry={load} />
            : <View className="gap-4"><Skeleton width={240} height={40} /><Skeleton width="100%" height={150} /><Skeleton width="100%" height={110} /></View>
        ) : (
          <View className="mt-4 gap-4">
            {/* On the narrowest phone the row runs out a little, so each bowl keeps 44 to press. */}
            {rows.map((row, n) => (
              <View key={row[0].from} className={width < 360 ? '-mx-[14px]' : ''}>
                <View className="flex-row flex-wrap items-center justify-between gap-x-3">
                  <AppText variant="bodySemibold">{dayRange(row[0].from, row[row.length - 1].to)}</AppText>
                  {target === undefined || n > 0 ? null : <TargetMark kcal={target} />}
                </View>
                <View className="mt-1 flex-row">
                  {target === undefined ? null : <View testID="target-line" className="absolute left-0" style={{ top: rimOf(bowlWidth) - 1, width: `${(row.length / columns) * 100}%` }}><TargetLine width="100%" /></View>}
                  {row.map((b, i) => (
                    <Pressable
                      key={b.from}
                      accessibilityRole="button"
                      accessibilityLabel={said(b)}
                      accessibilityState={byWeek ? { selected: b === chosen } : undefined}
                      aria-pressed={byWeek ? b === chosen : undefined}
                      onPress={() => open(b)}
                      className={`min-h-11 items-center rounded-lg active:opacity-60 ${interactive('hover:opacity-80', { inset: true })}`}
                      style={cell}
                    >
                      <DayBowl eaten={b.kcal ?? 0} target={full} width={bowlWidth} line={target !== undefined} />
                      <View className={`h-2 self-stretch ${i === 0 ? 'rounded-l' : ''} ${i === row.length - 1 ? 'rounded-r' : ''}`} style={{ backgroundColor: BOARD }} />
                      <AppText variant="caption" color={b.kcal == null ? 'secondary' : 'primary'} maxFontSizeMultiplier={1.2} className="mt-1 text-[12px] leading-[16px]" style={{ fontVariant: ['tabular-nums'] }}>
                        {b.kcal == null ? '–' : whole(b.kcal)}
                      </AppText>
                      <View className={`min-w-[24px] items-center rounded-full px-1.5 py-0.5 ${marked(b) ? 'bg-cta' : ''}`}>
                        <AppText variant="caption" maxFontSizeMultiplier={1.2} className="text-[12px] leading-[16px]" color={marked(b) ? 'inverse' : 'secondary'}>{label(b.from)}</AppText>
                      </View>
                    </Pressable>
                  ))}
                </View>
              </View>
            ))}
            {byWeek ? (
              <View accessibilityLiveRegion="polite" className="flex-row flex-wrap items-baseline gap-x-2">
                {chosen.kcal == null ? null : <AppText variant="title" role={undefined} style={{ fontVariant: ['tabular-nums'] }}>{whole(chosen.kcal)}</AppText>}
                <AppText variant="body" color="secondary">{t(chosen.kcal == null ? 'food.over.weekNone' : 'food.over.weekAverage', { day: formatDay(chosen.from, 'monthDay') })}</AppText>
              </View>
            ) : null}
            <SegmentedControl options={RANGES.map((r) => ({ value: r, label: t(`food.over.range.${r}`) }))} value={range} onChange={(r) => { setRange(r); setPicked(null) }} />
            {average ? (
              <View className="gap-2">
                <View className="flex-row gap-1">
                  {JARS.map((j) => <Jar key={j.macro} macro={j.macro} value={average[j.macro]} target={goals[j.target]} />)}
                </View>
                <AppText variant="caption" className="text-center">
                  {/* Nothing known comes through as 0. */}
                  {!average.fiber || average.fiber < 0.5 ? t('food.over.average') : t('food.over.averageFiber', { grams: whole(average.fiber) })}
                </AppText>
              </View>
            ) : (
              <Button size="pill" title={t('food.day.addFood')} onPress={() => router.push('/nutrition/log')} />
            )}
          </View>
        )}
      </ScrollView>
    </Screen>
  )
}
