import { Image, Platform, Pressable, Text, View } from 'react-native'
import { router } from 'expo-router'
import { formatDay, useTranslation } from '@lyftr/shared'
import { haptic } from '../../lib/haptics'
import { useOnPhone } from '../../lib/onPhone'
import { useTheme } from '../../theme/useTheme'
import type { RackDay } from '../dashboard/week'
import { interactive, linkProps } from '../ui'
import { Moon } from '../ui/icons'
import { STEEL } from '../ui/objects/hues'

const DISC = 38
const BRIGHT = require('../../../assets/bar/plate-bright.webp')
const PALE = require('../../../assets/bar/plate-pale.webp')

function Day({ entry, today, since }: { entry: RackDay; today: string; since: string | undefined }) {
  const { t } = useTranslation()
  const { colors, isDark } = useTheme()
  const onPhone = useOnPhone()
  const { day, how } = entry
  const now = day === today
  const sets = t('common.count.sets', { count: entry.groups.reduce((a, b) => a + b, 0) })
  const name = now ? t('common.day.today') : formatDay(day, 'weekdayLong')
  const label = how === 'done' ? t(!entry.queued ? 'home.rack.done' : onPhone ? 'home.rack.doneUnsaved' : 'home.rack.doneQueued', { day: name, sets })
    : how === 'none' ? t('home.rack.none', { day: name }) : t('home.rack.planned', { day: name, sets })
  // A day without a workout is a day of rest, never one that was missed.
  // Before the first workout there was nothing to rest from.
  const rested = how === 'none' && day < today && since !== undefined && day > since
  const body = (
    <>
      <View className="items-center justify-center" style={{ height: DISC + 4 }}>
        {how === 'done' ? <Image source={BRIGHT} style={{ width: DISC, height: DISC }} />
          : rested ? (
            <View className="items-center justify-center">
              <Image source={PALE} style={{ width: DISC, height: DISC, opacity: isDark ? 0.4 : 1 }} />
              <View className="absolute h-[22px] w-[22px] items-center justify-center rounded-full" style={{ backgroundColor: STEEL[isDark ? 'dark' : 'light'].pip }}><Moon size={14} color={colors.txSecondary} strokeWidth={2.2} /></View>
            </View>
          ) : how === 'none' ? <View className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: colors.txSecondary, opacity: 0.6 }} />
            : <View style={{ width: DISC - 2, height: DISC - 2, borderRadius: DISC, borderWidth: now ? 2.5 : 1.5, borderColor: now ? colors.txPrimary : colors.txSecondary, opacity: now ? 1 : 0.7 }} />}
      </View>
      <View className={`mt-0.5 items-center justify-center rounded-full ${now ? 'bg-cta' : ''}`} style={{ height: 26, width: 26 }}>
        <Text maxFontSizeMultiplier={1.3} className={`text-[13.5px] uppercase ${now ? 'font-sans-bold text-cta-ink' : 'font-sans-semibold text-tx-secondary'}`}>{formatDay(day, 'weekdayNarrow')}</Text>
      </View>
    </>
  )
  const box = 'min-w-0 flex-1 items-center'
  if (entry.workoutId === undefined) return <View accessible role={Platform.OS === 'web' ? 'img' : undefined} accessibilityLabel={label} className={box}>{body}</View>
  const href = `/workouts/${entry.workoutId}`
  return (
    <Pressable {...linkProps(href, () => { haptic.select(); router.navigate(href as never) })} accessibilityLabel={label} className={`${box} rounded-xl active:opacity-70 ${interactive('hover:opacity-85', { inset: true })}`}>
      {body}
    </Pressable>
  )
}

/** The week in one line: a plate for a day trained, a ring for one to come. */
export function WeekRow({ days, today, since }: { days: RackDay[]; today: string; /** The first day trained; absent before there is one. */ since?: string }) {
  const { t } = useTranslation()
  return (
    <View testID="week-row" role="group" aria-label={t('home.thisWeek.title')} className="flex-row">
      {days.map((d) => <Day key={d.day} entry={d} today={today} since={since} />)}
    </View>
  )
}
