import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Image, Pressable, ScrollView, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import {
  addDays, dayColours, formatDay, monthBefore, monthCells, todayStr, uiMessage, useTranslation,
  type HistoryRow, type UiMessage,
} from '@lyftr/shared'
import { AppText, Button, ErrorState, interactive, linkProps, Skeleton } from '../ui'
import { edgeBleed } from '../ui/ContentColumn'
import { OBJECT_IMAGES } from '../ui/objects/images'
import { DISCS } from '../progress/liftArt'
import { readRange } from '../../lib/historyRows'
import { useOnNewDay } from '../../lib/newDay'
import { useOnReceived } from '../../lib/received'

const SMALLEST = 26
const LARGEST = 45
const CELL = { flex: 1, minWidth: 0, height: 62 } as const
const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true }

// "Push A" and "Push B" are one day in the legend; any other two names are two.
// More names than this fill the screen before the month starts.
const LEGEND_NAMES = 3

export const legendName = (name: string) => name.trim().replace(/\s+[AB]$/i, '')

// Weeks of seven, the last one filled up. A row each: seven widths of a seventh, rounded to an
// iPhone's pixels, came to more than the row and put Sunday on the next one.
export function monthWeeks(month: string): (string | null)[][] {
  const cells = monthCells(month).map((day) => day || null)
  while (cells.length % 7) cells.push(null)
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7))
}

const Month = memo(function Month({ month, rows, colourOf }: { month: string; rows: HistoryRow[]; colourOf: (name: string) => number }) {
  const { t } = useTranslation()
  const today = todayStr()
  const inside = rows.filter((r) => r.day.startsWith(month))
  const moved = inside.map((r) => r.volume_lbs).filter((v) => v > 0)
  const least = Math.min(...moved)
  const most = Math.max(...moved)
  const size = (v: number) => (!(v > 0) ? SMALLEST : most > least ? SMALLEST + ((v - least) / (most - least)) * (LARGEST - SMALLEST) : LARGEST)
  return (
    <View className="mt-4">
      <View className="flex-row items-baseline justify-between gap-3">
        <AppText variant="heading">{formatDay(`${month}-01`, 'monthYearLong')}</AppText>
        <AppText variant="caption" color="secondary">{t('history.count', { count: inside.length })}</AppText>
      </View>
      {monthWeeks(month).map((week, w) => (
      <View key={w} testID="calendar-week" className="flex-row">
        {week.map((day, i) => {
          if (!day) return <View key={i} style={CELL} />
          const done = inside.filter((r) => r.day === day)
          const top = done.reduce<HistoryRow | undefined>((a, b) => (!a || b.volume_lbs > a.volume_lbs ? b : a), undefined)
          const lifted = !!top && (top.exercises.length > 0 || top.holds.length > 0)
          const body = (
            <View {...HIDDEN} className="items-center justify-end" style={{ pointerEvents: 'none' }}>
              {top ? (
                lifted
                  ? <Image source={DISCS[colourOf(top.name)]} style={{ width: size(top.volume_lbs), height: size(top.volume_lbs) }} />
                  : <Image source={OBJECT_IMAGES.shoe} style={{ width: 34, height: 34 }} resizeMode="contain" />
              ) : null}
              <View key={day === today ? 'today' : 'day'} className={`min-w-[24px] items-center rounded-full px-1 ${day === today ? 'bg-cta' : ''}`}>
                <AppText variant="caption" color={day === today ? 'inverse' : undefined} maxFontSizeMultiplier={1.3} className={`text-[12.5px] ${day > today ? 'opacity-40' : ''}`}>{Number(day.slice(8))}</AppText>
              </View>
            </View>
          )
          if (!top) return <View key={day} className="items-center justify-end" style={CELL}>{body}</View>
          const href = `/workouts/${top.id}`
          return (
            <Pressable
              key={day}
              {...linkProps(href, () => router.push(href as never))}
              accessibilityLabel={t('history.dayLabel', { date: formatDay(day, 'weekdayMonthDayLong'), names: done.map((r) => r.name).join(', ') })}
              style={CELL}
              className={`items-center justify-end active:opacity-70 ${interactive('hover:opacity-85', { inset: true })}`}
            >
              {body}
            </Pressable>
          )
        })}
      </View>
      ))}
    </View>
  )
})

/** A plate on every day trained, as large as what it moved, in the colour of its kind of day. */
export function MonthView({ header, bottom }: { header: React.ReactNode; bottom: number }) {
  const { t } = useTranslation()
  const [months, setMonths] = useState(() => {
    const now = todayStr().slice(0, 7)
    return [now, monthBefore(now)]
  })
  const [rows, setRows] = useState<HistoryRow[] | null>(null)
  const [error, setError] = useState<UiMessage | null>(null)
  const asked = useRef(0)
  const load = useCallback(() => {
    const mine = ++asked.current
    const to = addDays(`${months[0]}-28`, 4).slice(0, 7)
    readRange(`${months[months.length - 1]}-01`, addDays(`${to}-01`, -1)).then(
      (next) => { if (mine === asked.current) { setRows(next); setError(null) } },
      (cause) => { if (mine === asked.current) setError({ key: 'errors.unknown', cause }) },
    )
  }, [months])
  useEffect(load, [load])
  const focused = useRef(false)
  useFocusEffect(useCallback(() => {
    if (!focused.current) { focused.current = true; return }
    load()
  }, [load]))
  useOnReceived(load)
  useOnNewDay(load)

  const colourOf = dayColours([...(rows ?? [])].reverse().map((r) => r.name))
  // Each name in full beside its plate, for reading the month by.
  const legend = new Map<string, number>()
  for (const r of rows ?? []) if (r.exercises.length) legend.set(legendName(r.name), colourOf(r.name))

  return (
    <ScrollView style={edgeBleed.style} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: edgeBleed.pad, paddingBottom: 32 + bottom }}>
      {header}
      {error ? <ErrorState title={t('workouts.list.loadFailed')} message={uiMessage(error)} onRetry={load} /> : null}
      {!rows && !error ? <Skeleton height={400} radius={20} /> : null}
      {rows ? (
        <View className="w-full max-w-[620px]">
          {legend.size > 1 ? (
            <View className="mt-3 flex-row flex-wrap gap-x-4 gap-y-1">
              {[...legend].slice(0, LEGEND_NAMES).map(([name, colour]) => (
                <View key={name} className="max-w-full flex-row items-center gap-1.5">
                  <Image source={DISCS[colour]} style={{ width: 20, height: 20 }} />
                  <AppText variant="bodySemibold" numberOfLines={1} className="shrink text-[14px]">{name}</AppText>
                </View>
              ))}
              {legend.size > LEGEND_NAMES ? <AppText variant="caption">{t('history.legendOther')}</AppText> : null}
            </View>
          ) : null}
          {months.map((m) => <Month key={m} month={m} rows={rows} colourOf={colourOf} />)}
          <View className="mt-4">
            <Button variant="ghost" title={t('history.earlier')} onPress={() => setMonths((ms) => [...ms, monthBefore(ms[ms.length - 1])])} />
          </View>
        </View>
      ) : null}
    </ScrollView>
  )
}
