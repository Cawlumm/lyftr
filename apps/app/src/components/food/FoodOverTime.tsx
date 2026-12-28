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
import { haptic } from '../../lib/haptics'
import { DayBowl } from './DayBowl'
import { Jar } from './Jar'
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
  const bowlWidth = width < 380 ? 40 : 46
  const rows = Array.from({ length: Math.ceil(bowls.length / 7) }, (_, i) => bowls.slice(i * 7, i * 7 + 7))
  const label = (from: string) => (byWeek ? String(Number(from.slice(8))) : formatDay(from, 'weekdayNarrow').toUpperCase())
  const said = (b: typeof chosen) => [
    byWeek ? t('food.over.weekOf', { day: formatDay(b.from, 'monthDayLong') }) : formatDay(b.from, 'monthDayLong'),
    b.kcal == null ? t('food.over.nothing') : t('food.over.kcal', { kcal: whole(b.kcal) }),
  ].join(', ')
  const pickedWords = byWeek ? t(chosen.kcal == null ? 'food.over.weekNone' : 'food.over.weekAverage', { day: formatDay(chosen.from, 'monthDay') })
    : chosen.from === today ? t(chosen.kcal == null ? 'food.over.todayNone' : 'food.over.today')
      : t(chosen.kcal == null ? 'food.over.dayNone' : 'food.over.day', { day: formatDay(chosen.from, 'monthDay') })

  return (
    <Screen maxWidth={Platform.OS === 'web' ? 'medium' : undefined} tallSky>
      <ScrollView style={scrollBleed} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 + barInset }}>
        <PageHeader
          back={{ onPress: () => (router.canGoBack() ? router.back() : router.replace('/nutrition')), label: t('common.goBack') }}
          title={points ? (average ? t('food.over.title', { kcal: whole(average.kcal) }) : t('food.over.empty')) : undefined}
          subtitle={points && target !== undefined ? t(byWeek ? 'food.over.hintWeek' : 'food.over.hint', { kcal: whole(target) }) : undefined}
        />
        {points == null ? (
          error ? <ErrorState size="page" title={t('food.over.failed')} message={uiMessage(error)} onRetry={load} />
            : <View className="gap-4"><Skeleton width={240} height={40} /><Skeleton width="100%" height={150} /><Skeleton width="100%" height={110} /></View>
        ) : (
          <View className="mt-3 gap-3">
            {rows.map((row) => (
              <View key={row[0].from}>
                <View className="flex-row">
                  {row.map((b) => (
                    <Pressable
                      key={b.from}
                      accessibilityRole="button"
                      accessibilityLabel={said(b)}
                      accessibilityState={{ selected: b === chosen }}
                      aria-pressed={b === chosen}
                      onPress={() => { haptic.select(); setPicked(b.from) }}
                      className={`min-h-11 items-center justify-end rounded-lg ${interactive('hover:opacity-80', { inset: true })}`}
                      style={{ width: `${100 / 7}%` }}
                    >
                      <DayBowl eaten={b.kcal ?? 0} target={full} width={bowlWidth} />
                    </Pressable>
                  ))}
                </View>
                <View style={{ height: 8, borderRadius: 4, backgroundColor: BOARD }} />
                <View className="flex-row pt-1" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
                  {row.map((b) => (
                    <View key={b.from} style={{ width: `${100 / 7}%` }} className="items-center">
                      <View className={`min-w-[24px] items-center rounded-full px-1 py-0.5 ${b === chosen ? 'bg-cta' : ''}`}>
                        <AppText variant="caption" maxFontSizeMultiplier={1.3} color={b === chosen ? 'inverse' : 'secondary'}>{label(b.from)}</AppText>
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            ))}
            <View accessibilityLiveRegion="polite" className="flex-row flex-wrap items-baseline gap-x-2">
              {chosen.kcal == null ? null : <AppText variant="title" role={undefined} style={{ fontVariant: ['tabular-nums'] }}>{whole(chosen.kcal)}</AppText>}
              <AppText variant="body" color="secondary">{pickedWords}</AppText>
            </View>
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
