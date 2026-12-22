import { useEffect } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { Redirect, router } from 'expo-router'
import { countParams, daysBetween, formatNumber, suggestNextDay, upcomingDayLabel, useTranslation } from '@lyftr/shared'
import { useSettingsStore, useWorkoutOutbox } from '../../lib/lyftr'
import { useWorkoutOutcome } from '../../lib/workoutOutcome'
import { useFirstFinish, type FirstFinish } from '../../lib/firstFinish'
import { useTheme } from '../../theme/useTheme'
import { AuthFrame } from '../auth/AuthFrame'
import { AppText, Button } from '../ui'
import { ChevronRight, Smartphone, TrendingUp } from '../ui/icons'
import { PRESS, interactive } from '../ui/interaction'
import { Arrive, LayerContext, type Layer } from '../ui/Arrive'
import { Driven, FallingBar, MascotLift, useDrive, useFalling } from './MascotLift'

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View className="flex-1 items-center px-1" accessible accessibilityLabel={`${value} ${label}`}>
      <AppText variant="numeric" style={{ fontSize: 26, lineHeight: 34 }}>{value}</AppText>
      <AppText variant="caption" color="secondary" className="text-center text-[13px] leading-[18px]">{label}</AppText>
    </View>
  )
}

// Everything is readable, and Done works, while the bar is still on its way.
const OPENS: Layer = { leaving: false, dir: 1, quiet: false, arrives: true, delay: 30, keepsChrome: true }

const CARD = 'rounded-[20px] border border-surface-border bg-surface-raised'

function Finished({ finish }: { finish: FirstFinish }) {
  const { t } = useTranslation()
  const { accent, colors } = useTheme()
  const daysPerWeek = useSettingsStore((s) => s.settings.days_per_week)
  // Gone from the queue means the server has it (or the entry was deleted): nothing left to say.
  const queued = useWorkoutOutbox((s) => s.entries.some((e) => e.client_id === finish.clientId))
  const { exercises, sets, planned, minutes, share } = finish.recap
  const next = suggestNextDay(daysPerWeek, finish.day)
  const rested = daysBetween(finish.day, next) > 1

  // An upload that lands while this is open brings its suggestions with it. They are said here, so
  // the toast it left for the Workouts list goes.
  const outcome = useWorkoutOutcome((s) => s.outcome)
  useEffect(() => {
    if (outcome?.kind !== 'saved') return
    if (outcome.progression) useFirstFinish.getState().suggest(outcome.progression)
    useWorkoutOutcome.getState().clear()
  }, [outcome])
  const review = finish.progression && finish.progression.count > 0 ? finish.progression : null

  const drive = useDrive()
  const falling = useFalling()
  const done = () => router.dismissTo('/')
  // Over Home, so Back from the plan lands there and not on this screen.
  const openReview = (programId: number) => {
    done()
    router.navigate(`/programs/${programId}`)
  }

  return (
    <LayerContext.Provider value={OPENS}>
      <AuthFrame hero>
        <FallingBar falling={falling} />
        <ScrollView className="flex-1" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, paddingTop: 28, paddingBottom: 16 }}>
          <MascotLift drive={drive} falling={falling} />
          <Arrive at={0}><Driven drive={drive} share={1} swells>
            <AppText variant="title" headingLevel={1} className="mt-3 text-center text-[32px] leading-[38px]" style={{ letterSpacing: -0.6 }}>
              {t(share === 'some' ? 'workouts.finished.titleStart' : 'workouts.finished.title')}
            </AppText>
          </Driven></Arrive>
          <Arrive at={1}><Driven drive={drive} share={0.75}>
            <AppText variant="body" color="secondary" className="mb-5 mt-1.5 text-center leading-[22px]">
              {share === 'all' ? t('workouts.finished.all') : t('workouts.finished.partial', { done: formatNumber(sets), ...countParams(planned) })}
            </AppText>
            <View className={`${CARD} flex-row py-3.5`}>
              <Stat value={formatNumber(exercises)} label={t('workouts.finished.exercises', { count: exercises })} />
              <Stat value={formatNumber(sets)} label={t('workouts.finished.sets', { count: sets })} />
              <Stat value={minutes > 0 ? formatNumber(minutes) : t('workouts.finished.underOne')} label={t('workouts.finished.minutes', { count: Math.max(1, minutes) })} />
            </View>
          </Driven></Arrive>
          <Arrive at={2}><Driven drive={drive} share={0.5}>
            {next ? (
              <View className={`${CARD} mt-3.5 p-4`} testID="finish-next">
                <AppText variant="caption" color="secondary" className="font-sans-bold">{t('workouts.finished.nextUp')}</AppText>
                <View className="mt-1 flex-row flex-wrap items-center justify-between gap-x-3">
                  <AppText variant="heading" headingLevel={2} className="shrink text-[19px] leading-[25px]">{finish.nextDayName ?? t('workouts.finished.nextWorkout')}</AppText>
                  <AppText variant="bodySemibold" style={{ color: accent }}>{upcomingDayLabel(next)}</AppText>
                </View>
                {rested ? <AppText variant="caption" color="secondary" className="mt-0.5 text-[13px] leading-[19px]">{t('workouts.finished.restHint')}</AppText> : null}
              </View>
            ) : null}
            {review ? (
              <Pressable
                testID="finish-review"
                accessibilityRole="button"
                onPress={() => openReview(review.program_id)}
                className={`${CARD} mt-3.5 flex-row items-center gap-3 px-4 py-3 ${PRESS.card} ${interactive('hover:bg-surface-muted')}`}
              >
                <TrendingUp size={20} color={accent} />
                <View className="min-w-0 flex-1">
                  <AppText variant="bodySemibold">{t('workouts.finished.review')}</AppText>
                  <AppText variant="caption" color="secondary" className="text-[13px] leading-[19px]">{t('workouts.finished.reviewCount', { count: review.count })}</AppText>
                </View>
                <ChevronRight size={18} color={colors.txMuted} />
              </Pressable>
            ) : null}
            {queued ? (
              <View className="mt-3.5 flex-row items-start gap-2.5 px-1" role="status" testID="finish-queued">
                <Smartphone size={18} color={colors.txMuted} />
                <AppText variant="caption" color="secondary" className="shrink text-[13px] leading-[19px]">{`${t('outbox.queuedTitle')}. ${t('outbox.queuedDescription')}`}</AppText>
              </View>
            ) : null}
          </Driven></Arrive>
        </ScrollView>
        <View className="pb-5 pt-2">
          <Button size="pill" title={t('common.done')} onPress={done} />
        </View>
      </AuthFrame>
    </LayerContext.Provider>
  )
}

// After the first workout an account finishes: what was done, what comes next and when. Everything
// on it was on the phone already, so it never waits for the server.
export function FirstFinishScreen() {
  const finish = useFirstFinish((s) => s.finish)
  useEffect(() => () => useFirstFinish.getState().clear(), [])
  if (!finish) return <Redirect href="/" />
  return <Finished finish={finish} />
}
