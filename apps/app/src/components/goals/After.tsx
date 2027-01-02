// After a goal session, a page at a time: the thing earned, the week so far, once how many weeks he
// should cheer for, and once that the free week has started. A step passed or the goal reached comes
// before all of it: its page is on the climb, and what was earned besides waits for the next session.
import { useEffect, useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { router, type Href } from 'expo-router'
import { addDays, daysBetween, formatDay, upcomingDayLabel, useTranslation, weekStartOf } from '@lyftr/shared'
import { AppText, Loading } from '../ui'
import { HIDDEN } from '../ui/hidden'
import { haptic } from '../../lib/haptics'
import { useAccess } from '../../shop'
import { Answers, Hop, Page } from './Ask'
import { useWarmClimb } from './climbArt'
import { isWin, sessionDaysThisWeek, useGoalData, weeksInARow } from './data'
import { EARNED_POSE, GearedMascot, useWorn } from './gear'
import { Earned } from './Passed'
import type { Gear } from './rewards'
import { sessionTotal } from './progress'
import { keep, told, wear } from './store'
import { Week } from './Week'

const WEEK = 'week' as const
const PRO = { pathname: '/pro', params: { from: 'goal' } } as unknown as Href

export function After({ gear, onDone }: { gear?: Gear; onDone: () => void }) {
  const { t } = useTranslation()
  const data = useGoalData()
  const access = useAccess()
  const { height } = useWindowDimensions()
  useWarmClimb()
  const worn = useWorn()
  const until = data.next?.free.open ? data.next.free.until : undefined
  // On its last day there is nothing started to tell of.
  const freeDue = !data.freeTold && access.pro === false && !!until && until > data.today
  const [at, setAt] = useState<'gear' | 'week' | 'aim' | 'free' | 'done' | null>(null)
  // Settled once: the workouts are read again while a page is up.
  if (data.ready && at === null) setAt(isWin(data.next) ? (freeDue ? 'free' : 'done') : gear ? 'gear' : WEEK)
  useEffect(() => {
    if (at === 'done') onDone()
    if (at === 'gear' && gear) told(gear)
    // Once for each page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at])
  if (at === null || at === 'done') return <Loading />

  const afterAim = () => (freeDue ? setAt('free') : onDone())
  const afterWeek = () => (data.aim === null ? setAt('aim') : afterAim())

  const week = () => setAt(WEEK)
  if (at === 'gear' && gear) {
    return (
      <Earned picture={<GearedMascot pose={EARNED_POSE} size={240} worn={[gear]} />} name={t(`goals.gear.${gear}.name`)} line={t(`goals.gear.${gear}.line`)}
        onPutOn={() => { haptic.commit(); wear(gear, true); week() }} onNotNow={week} />
    )
  }
  if (at === 'aim') {
    return (
      <Page pose="mascotLookup" title={t('goals.aim.ask')} subtitle={t('goals.aim.sub')}>
        <Answers<2 | 4 | 8> label={t('goals.aim.ask')} answers={([2, 4, 8] as const).map((value) => ({ value, label: t('goals.aim.option', { count: value }) }))}
          onPick={(aim) => { keep({ aim }); afterAim() }} />
      </Page>
    )
  }
  if (at === 'free' && until) {
    const leave = (to?: Href) => { keep({ freeTold: true }); onDone(); if (to) router.push(to) }
    const span = Array.from({ length: Math.min(14, Math.max(1, daysBetween(data.today, until) + 1)) }, (_, i) => ({ day: addDays(data.today, i), mark: 'free' as const }))
    return (
      <Page pose="mascotBuddy" title={t('goals.free.started')} subtitle={t('goals.free.what', { day: upcomingDayLabel(until) })}
        cta={{ label: t('goals.climb.goOn'), arrow: false, onPress: () => leave() }}
        others={[{ label: t('goals.free.see'), onPress: () => leave(PRO) }]}>
        <View className="gap-1">
          <Week days={span} today={data.today} label={t('goals.free.span', { day: upcomingDayLabel(until) })} />
          <View className="flex-row justify-between gap-3" {...HIDDEN}>
            <AppText variant="bodySemibold">{t('common.day.today')}</AppText>
            <AppText variant="bodySemibold" className="shrink text-right">{upcomingDayLabel(until)}</AppText>
          </View>
        </View>
        <AppText variant="bodySemibold" className="text-center">{t('goals.free.noCard')}</AppText>
      </Page>
    )
  }
  const running = data.running
  const state = running ? data.states[running.goal] : undefined
  const total = running && state ? sessionTotal(state, running.started_at) : null
  const trained = sessionDaysThisWeek(data)
  const done = trained.length
  const days = data.days ?? 3
  const weeks = weeksInARow(data)
  const cheer = data.aim === null || weeks < 1 ? undefined
    : weeks >= data.aim ? t('goals.after.reached', { count: data.aim }) : t('goals.after.toward', { n: weeks, of: data.aim })
  // The one to come: the day the plan opens again, when that is still this week.
  const monday = weekStartOf(data.today)
  const soonest = data.next?.kind === 'session' && data.next.from ? data.next.from : addDays(data.today, 2)
  const coming = done < days && soonest > data.today && weekStartOf(soonest) === monday ? soonest : undefined
  const thisWeek = Array.from({ length: 7 }, (_, i) => addDays(monday, i))
    .map((day) => ({ day, mark: trained.includes(day) ? 'plate' as const : day === coming ? 'next' as const : 'none' as const }))
  return (
    <Page title={done > days ? t('goals.after.over', { n: done }) : t('goals.after.week', { n: done, of: days })} subtitle={cheer}
      cta={{ label: t('goals.climb.goOn'), arrow: false, onPress: afterWeek }}>
      {total ? (
        <View className="gap-1">
          <AppText variant="display" role="none" className="text-center text-[34px] leading-[41px]">
            {t(total.timed ? 'goals.after.secs' : running!.goal === 'pushups' ? 'goals.after.pushups' : 'goals.after.reps', { count: total.value })}
          </AppText>
          {total.more ? <AppText variant="bodySemibold" color="secondary" className="text-center">{t('goals.after.more', { count: total.more })}</AppText> : null}
        </View>
      ) : null}
      {/* The jumping pose has no drawing with gear: wearing something, he waves. */}
      <View className="items-center"><Hop pose={worn.length ? 'mascotBuddy' : 'mascotJump'} size={Math.min(204, height * 0.24)} hop={1} /></View>
      <Week days={thisWeek} today={data.today} label={t('goals.week.rowSays', { days: thisWeek.filter((d) => d.mark === 'plate').map((d) => formatDay(d.day, 'weekdayLong')).join(', ') })} />
    </Page>
  )
}
