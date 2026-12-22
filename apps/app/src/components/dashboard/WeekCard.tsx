import { View } from 'react-native'
import { addDays, formatDay, plannedDaysThisWeek, todayStr, useTranslation, weekStartOf } from '@lyftr/shared'
import { AppText } from '../ui'
import { Check } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'

// This week's workouts against the days a week the person said: a tick for a day trained, a dashed
// ring for the days left to train. Without that answer it only counts.
export function WeekCard({ trained, daysPerWeek, className = '' }: { trained: string[]; daysPerWeek?: number; className?: string }) {
  const { t } = useTranslation()
  const { accent, colors } = useTheme()
  const today = todayStr()
  const monday = weekStartOf(today)
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i))
  const done = trained.filter((d) => d >= monday && d <= days[6]).length
  const planned = daysPerWeek ? plannedDaysThisWeek({ daysPerWeek, trained, today }) : []
  return (
    <View testID="home-week" className={`rounded-[20px] border border-surface-border bg-surface-raised p-[18px] ${className}`}>
      <View className="flex-row flex-wrap items-baseline justify-between gap-x-3">
        <AppText variant="heading">{t('home.thisWeek.title')}</AppText>
        <AppText variant="bodySemibold" color="secondary" className="text-sm">
          {daysPerWeek && done <= daysPerWeek ? t('home.thisWeek.of', { done, count: daysPerWeek }) : t('home.thisWeek.count', { count: done })}
        </AppText>
      </View>
      <View className="mt-4 flex-row justify-between">
        {days.map((day) => {
          const isDone = trained.includes(day)
          const isPlanned = !isDone && planned.includes(day)
          return (
            <View
              key={day}
              accessible
              accessibilityRole="text"
              accessibilityLabel={t(isDone ? 'home.thisWeek.day.done' : isPlanned ? 'home.thisWeek.day.planned' : 'home.thisWeek.day.none', { day: formatDay(day, 'weekdayLong') })}
              className="items-center gap-2"
            >
              <AppText variant="caption" className="font-sans-bold" style={{ color: day === today ? accent : colors.txMuted }}>{formatDay(day, 'weekdayNarrow')}</AppText>
              <View
                className={`h-7 w-7 items-center justify-center rounded-full ${isDone ? 'bg-primary' : isPlanned ? '' : 'bg-surface-muted'}`}
                style={isPlanned ? { borderWidth: 2, borderStyle: 'dashed', borderColor: accent } : undefined}
              >
                {isDone ? <Check size={16} color="#ffffff" strokeWidth={2.5} /> : null}
              </View>
            </View>
          )
        })}
      </View>
    </View>
  )
}
