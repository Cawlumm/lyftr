import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { eachDayOfInterval } from 'date-fns/eachDayOfInterval'
import { endOfWeek } from 'date-fns/endOfWeek'
import { format } from 'date-fns/format'
import { isSameDay } from 'date-fns/isSameDay'
import { startOfWeek } from 'date-fns/startOfWeek'
import { subWeeks } from 'date-fns/subWeeks'
import { formatDate, useTranslation, workoutDay, type Workout } from '@lyftr/shared'
import { AppText, Card, SectionHeader } from '../ui'
import { Activity } from '../ui/icons'
import { haptic } from '../../lib/haptics'
import { useTheme } from '../../theme/useTheme'

// The seven weekday rows of the heatmap; every other one carries a letter.
const WEEKDAY_ROWS = [0, 1, 2, 3, 4, 5, 6] as const

/** Twelve weeks of days trained. `now` is when the page last read, not when it was mounted. */
export function ConsistencyCard({ workouts, now, wide }: { workouts: Workout[]; now: Date; wide: boolean }) {
  const { t } = useTranslation()
  const { colors, brand, isDark } = useTheme()
  const [heatSel, setHeatSel] = useState<{ day: Date; count: number } | null>(null)
  // Cell fill in explicit hex (opacity classes wash out on the light theme): empty is a visible
  // grey, and a workout day is solid cyan that gets more prominent with the count in both themes.
  const heatFill = (count: number, future: boolean) => {
    if (future) return colors.muted
    if (count === 0) return colors.border
    if (count === 1) return isDark ? brand.cyanEdge : brand.cyan
    return isDark ? brand.cyanLight : brand.cyanEdge
  }
  const heatmapStart = startOfWeek(subWeeks(now, 11), { weekStartsOn: 1 })
  const heatmapDays = eachDayOfInterval({ start: heatmapStart, end: endOfWeek(now, { weekStartsOn: 1 }) })
  const workoutDayMap = new Map<string, number>()
  workouts.forEach((w) => {
    // Bucketed by the workout's recorded day, not the device's.
    const k = workoutDay(w)
    workoutDayMap.set(k, (workoutDayMap.get(k) || 0) + 1)
  })
  const heatmapWeeks: Date[][] = []
  for (let i = 0; i < heatmapDays.length; i += 7) heatmapWeeks.push(heatmapDays.slice(i, i + 7))
  const monthLabels: (string | null)[] = heatmapWeeks.map((week, i) => {
    const m = formatDate(week[0], 'monthShort')
    if (i === 0) return m
    return m !== formatDate(heatmapWeeks[i - 1][0], 'monthShort') ? m : null
  })
  const heatCell = wide ? 20 : 12
  const heatGap = wide ? 4 : 2
  return (
    <Card>
      <SectionHeader
        icon={Activity}
        title={t('home.consistency.title')}
        right={<AppText variant="caption" color="muted">{t('home.consistency.range')}</AppText>}
        className="mb-3"
      />
      {workouts.length === 0 ? (
        <View className="items-center justify-center gap-2 py-6">
          <AppText variant="caption" color="muted">{t('home.consistency.empty')}</AppText>
        </View>
      ) : (
        <>
          <View className="flex-row" style={{ gap: heatGap, marginBottom: 2 }}>
            <View style={{ width: 14 }} />
            {heatmapWeeks.map((_, i) => (
              <View key={i} className="flex-1">
                <Text className={`${wide ? 'text-[11px]' : 'text-[9px]'} text-tx-muted`} numberOfLines={1}>{monthLabels[i] ?? ''}</Text>
              </View>
            ))}
          </View>
          <View className="flex-row" style={{ gap: heatGap }}>
            <View style={{ width: 14, gap: heatGap }}>
              {WEEKDAY_ROWS.map((di) => (
                <View key={di} className={wide ? 'justify-center' : 'h-3 justify-center'} style={wide ? { height: heatCell } : undefined}>
                  <Text className={`${wide ? 'text-[11px]' : 'text-[9px]'} text-tx-muted/60`}>{di % 2 === 0 ? formatDate(heatmapWeeks[0][di], 'weekdayNarrow') : ''}</Text>
                </View>
              ))}
            </View>
            {heatmapWeeks.map((week, wi) => (
              <View key={wi} testID="heatmap-week" className="flex-1" style={{ gap: heatGap }}>
                {week.map((day, di) => {
                  const k = format(day, 'yyyy-MM-dd')
                  const count = workoutDayMap.get(k) || 0
                  const future = day > now
                  const isSel = heatSel != null && isSameDay(heatSel.day, day)
                  return (
                    <Pressable
                      key={di}
                      onPress={() => { haptic.select(); setHeatSel((c) => (c && isSameDay(c.day, day) ? null : { day, count })) }}
                      style={{
                        height: heatCell,
                        borderRadius: wide ? 4 : 2,
                        backgroundColor: heatFill(count, future),
                        borderWidth: isSel ? 1.5 : 0,
                        borderColor: brand.cyanLight,
                      }}
                    />
                  )
                })}
              </View>
            ))}
          </View>
          {heatSel ? (
            <AppText variant="caption" color="muted" className="mt-1.5">
              {heatSel.count > 0 ? t('home.heatmap.workouts', { date: formatDate(heatSel.day, 'monthDay'), count: heatSel.count }) : t('home.heatmap.restDay', { date: formatDate(heatSel.day, 'monthDay') })}
            </AppText>
          ) : null}
          <View className="mt-2 flex-row items-center justify-end gap-1.5">
            <Text className="text-[9px] text-tx-muted">{t('home.heatmap.less')}</Text>
            {[colors.border, isDark ? brand.cyanEdge : brand.cyan, isDark ? brand.cyanLight : brand.cyanEdge].map((c, i) => (
              <View key={i} style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: c }} />
            ))}
            <Text className="text-[9px] text-tx-muted">{t('home.heatmap.more')}</Text>
          </View>
        </>
      )}
    </Card>

  )
}
