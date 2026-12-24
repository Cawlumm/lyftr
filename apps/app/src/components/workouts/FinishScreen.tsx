import { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { Redirect, router } from 'expo-router'
import { countParams, daysBetween, formatNumber, suggestNextDay, todayStr, upcomingDayLabel, useTranslation, type Workout } from '@lyftr/shared'
import { client, useAuthStore, useServerStore, useSettingsStore, useWorkoutOutbox } from '../../lib/lyftr'
import { useWorkoutOutcome } from '../../lib/workoutOutcome'
import { useFinished, type Finished } from '../../lib/finished'
import { useOnPhone, useQueuedWords } from '../../lib/onPhone'
import { useTheme } from '../../theme/useTheme'
import { AuthFrame } from '../auth/AuthFrame'
import { AppText, Button } from '../ui'
import { ChevronRight, Smartphone, TrendingUp } from '../ui/icons'
import { PRESS, interactive } from '../ui/interaction'
import { Arrive, LayerContext, type Layer } from '../ui/Arrive'
import { Driven, FallingBar, MascotLift, useDrive, useFalling } from './MascotLift'
import { Rack, rackSize } from '../dashboard/Rack'
import { nextWhen, rackWeek } from '../dashboard/week'
import { filledWeek } from '../../lib/weekOnPhone'
import { pendingAsWorkout } from '../../lib/pendingUploads'
import { useGymMotion } from './gym/moments'

// Plates stay plates down to here; a page still too long scrolls.
const LEAST_STACK = 90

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

function Page({ finish }: { finish: Finished }) {
  const { t } = useTranslation()
  const { accent, colors } = useTheme()
  const onPhone = useOnPhone()
  const words = useQueuedWords()
  const daysPerWeek = useSettingsStore((s) => s.settings.days_per_week)
  // Gone from the queue means the server has it (or the entry was deleted): nothing left to say.
  const queued = useWorkoutOutbox((s) => s.entries.some((e) => e.client_id === finish.clientId))
  const { exercises, sets, planned, minutes, share } = finish.recap
  const next = suggestNextDay(daysPerWeek, finish.day)
  const { less } = useGymMotion()
  const { height } = useWindowDimensions()
  const bests = useBestCount(finish)
  const week = useWholeWeek(finish)
  const { first, name } = finish
  const rested = daysBetween(finish.day, next) > 1

  // An upload that lands while this is open brings its suggestions with it. They are said here, so
  // the toast it left for the Workouts list goes.
  const outcome = useWorkoutOutcome((s) => s.outcome)
  useEffect(() => {
    if (outcome?.kind !== 'saved') return
    // Another workout's upload can land while this page is open: its bests are not this one's.
    if (outcome.clientId === finish.clientId) useFinished.getState().answered(outcome)
    useWorkoutOutcome.getState().clear()
  }, [outcome, finish.clientId])
  const review = finish.progression && finish.progression.count > 0 ? finish.progression : null

  // Rows under the fold are cut at the shelf, so the rack takes less height until the page fits.
  const full = rackSize({ wide: false, short: height < 700 })
  const [shrink, setShrink] = useState(0)
  const room = useRef(0)
  const fit = (content: number) => {
    if (room.current > 0) setShrink((by) => Math.max(0, Math.min(full.stack - LEAST_STACK, by + Math.ceil(content - room.current))))
  }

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
        <ScrollView testID="finish-scroll" onLayout={(e) => { room.current = e.nativeEvent.layout.height }} onContentSizeChange={(_w, content) => fit(content)} className="flex-1" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, paddingTop: 28, paddingBottom: 16 }}>
          <MascotLift drive={drive} falling={falling} />
          <Arrive at={0}><Driven drive={drive} share={1} swells>
            <AppText variant="title" headingLevel={1} className="mt-3 text-center text-[32px] leading-[38px]" style={{ letterSpacing: -0.6 }}>
              {share === 'some' ? t('workouts.finished.titleStart') : first ? t('workouts.finished.title') : t('workouts.finished.named', { name })}
            </AppText>
          </Driven></Arrive>
          <Arrive at={1}><Driven drive={drive} share={0.75}>
            {share !== 'all' || first ? (
              <AppText variant="body" color="secondary" className="mt-1.5 text-center leading-[22px]">
                {share === 'all' ? t('workouts.finished.all') : t('workouts.finished.partial', { done: formatNumber(sets), ...countParams(planned) })}
              </AppText>
            ) : null}
            {onPhone && first && !queued ? (
              <AppText variant="body" color="secondary" className="text-center leading-[22px]">{t('workouts.finished.savedOnPhone')}</AppText>
            ) : null}
            {/* A first workout says the next one on its own card, and that it waits, under it. */}
            {!first && queued ? (
              <View role="status" testID="finish-queued"><AppText variant="body" color="secondary" className="mt-1.5 text-center leading-[22px]">{t(onPhone ? 'workouts.finished.notSaved' : 'workouts.finished.onPhone')}</AppText></View>
            ) : !first && finish.nextDayName ? (
              <View testID="finish-next"><AppText variant="body" color="secondary" className="mt-1.5 text-center leading-[22px]">{nextWhen(next, todayStr(), finish.nextDayName, t)}</AppText></View>
            ) : null}
            <View className="mt-5 flex-row border-y border-surface-border py-3.5">
              {first || bests === null ? <Stat value={formatNumber(exercises)} label={t('workouts.finished.exercises', { count: exercises })} /> : null}
              <Stat value={formatNumber(sets)} label={t('workouts.finished.sets', { count: sets })} />
              <Stat value={minutes > 0 ? formatNumber(minutes, { decimals: 0, grouped: true }) : t('workouts.finished.underOne')} label={t('workouts.finished.minutes', { count: Math.max(1, minutes) })} />
              {!first && bests !== null ? <Stat value={formatNumber(bests)} label={t('workouts.finished.bests', { count: bests })} /> : null}
            </View>
          </Driven></Arrive>
          <Arrive at={2}><Driven drive={drive} share={0.5}>
            {!first ? (
              <View className="mt-5">
                <Rack days={week.map((d) => (d.day === finish.day ? { ...d, queued, workoutId: undefined } : d))} today={finish.day} size={{ height: full.height - shrink, stack: full.stack - shrink }} drop={!less} />
              </View>
            ) : next ? (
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
            {first && queued ? (
              <View className="mt-3.5 flex-row items-start gap-2.5 px-1" role="status" testID="finish-queued">
                <Smartphone size={18} color={colors.txMuted} />
                <AppText variant="caption" color="secondary" className="shrink text-[13px] leading-[19px]">{`${words.title}. ${words.description}`}</AppText>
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

// New bests: the phone's own count at once, and the server's once it has the workout (it compares
// with everything, also what the phone never held). A server from before summaries keeps the phone's.
function useBestCount(finish: Finished): number | null {
  const [answer, setAnswer] = useState<number | null>(null)
  const id = finish.workoutId
  useEffect(() => {
    if (id === undefined || finish.first) return
    let gone = false
    client.workoutAPI.summary(id).then((s) => { if (!gone && Array.isArray(s?.bests)) setAnswer(s.bests.length) }, () => {})
    return () => { gone = true }
  }, [id, finish.first])
  return answer ?? finish.bests
}

// The rack opens as the phone held it, then takes what the server and the queue have of that week:
// the phone may hold none, right after signing in. Plates only come, into pegs already standing.
function useWholeWeek(finish: Finished) {
  const [week, setWeek] = useState(finish.week)
  const day = finish.day
  useEffect(() => {
    let gone = false
    const fill = (listed: Workout[]) => {
      if (gone) return
      const serverUrl = useServerStore.getState().serverUrl
      const userId = useAuthStore.getState().user?.id
      const starts = new Set(listed.map((w) => Date.parse(w.started_at)))
      const queued = useWorkoutOutbox.getState().entries
        .filter((e) => e.server_url === serverUrl && e.user_id === userId && !starts.has(Date.parse(String(e.payload.started_at))))
        .map(pendingAsWorkout)
      setWeek((held) => filledWeek(held, rackWeek({ today: day, listed, queued, plan: null })))
    }
    // With no answer, what waits on the phone still counts.
    client.workoutAPI.list({ limit: 84 }).then((ws) => fill(Array.isArray(ws) ? ws : []), () => fill([]))
    return () => { gone = true }
  }, [day])
  return week
}

// After every finished workout: what was done, the week with it on, and what comes next. All of it was
// on the phone already, so it never waits for the server.
export function FinishScreen() {
  const finish = useFinished((s) => s.finish)
  useEffect(() => () => useFinished.getState().clear(), [])
  if (!finish) return <Redirect href="/" />
  return <Page finish={finish} />
}
