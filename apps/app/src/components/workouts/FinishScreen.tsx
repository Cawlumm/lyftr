import { useCallback, useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { Redirect, router } from 'expo-router'
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { addDays, countParams, formatNumber, lifterStage, sentenceCase, suggestNextDay, todayStr, upcomingDayLabel, useTranslation, type Workout } from '@lyftr/shared'
import { namedDay } from '../../lib/daySize'
import { client, useAuthStore, useServerStore, useSettingsStore, useWorkoutOutbox, useWorkoutSession } from '../../lib/lyftr'
import { useWorkoutOutcome } from '../../lib/workoutOutcome'
import { useFinished, type Finished } from '../../lib/finished'
import { AFTER_FIRST_WORKOUT, type AfterFirstWorkoutStep } from '../../lib/afterFirstWorkout'
import { usePickedDay } from '../../lib/pickedDay'
import { useQueuedWords } from '../../lib/onPhone'
import { useTheme } from '../../theme/useTheme'
import { AuthFrame } from '../auth/AuthFrame'
import { AppText, Button } from '../ui'
import { edgeBleed } from '../ui/ContentColumn'
import { HIDDEN } from '../ui/hidden'
import { FADE_ALWAYS, FINISH_BAR, STACK_MOTION } from '../../theme/lyftrMotion'
import { ChevronRight, Smartphone, TrendingUp } from '../ui/icons'
import { PRESS, interactive } from '../ui/interaction'
import { Arrive, LayerContext, type Layer } from '../ui/Arrive'
import { FinishBar } from './FinishBar'
import { Driven, FallingBar, MascotLift, useDrive, useFalling } from './MascotLift'
import { PickDaySheet } from '../dashboard/PickDaySheet'
import { Rack, rackSize } from '../dashboard/Rack'
import { nextWhen, rackWeek, WEEK_WORKOUTS } from '../dashboard/week'
import { filledWeek } from '../../lib/weekOnPhone'
import { pendingAsWorkout } from '../../lib/pendingUploads'
import { useSuggestionsLeft } from '../../shop/free'
import { useGymMotion } from './gym/moments'
import { reached } from '../stack/heights'
import { spendJoke, takeJoke, type Play } from '../mascot'
import { StackFigure } from '../stack/StackFigure'
import { WeekRow } from '../stack/WeekRow'
import { WeeksLine, weeksOf } from '../stack/WeeksLine'
import { platesOf } from '../stack/useStack'
import { useWeekDays } from '../../shop/fit'
import { useFinishPopup, useHomeGear } from '../../shop/goals'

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

// The stack before and with this workout. Null when the phone holds none, so there is nothing to
// put a plate on. A second one on the same day adds none.
function stacked({ day, first, trained }: Finished) {
  const held = trained ?? []
  if (!first && !held.length) return null
  const before = platesOf(held, day)
  const now = platesOf([...held, day], day)
  const drops = now > before
  return { plates: now, drops, was: reached(drops ? now - 1 : now), is: reached(now) }
}

// Everything is readable, and Done works, while the bar is still on its way.
const OPENS: Layer = { leaving: false, dir: 1, quiet: false, arrives: true, delay: 30, keepsChrome: true }

const CARD = 'rounded-[20px] border border-surface-border bg-surface-raised'

function Page({ finish, after }: { finish: Finished; after: readonly AfterFirstWorkoutStep[] }) {
  const { t } = useTranslation()
  const { accent, colors } = useTheme()
  const words = useQueuedWords()
  const daysPerWeek = useSettingsStore((s) => s.settings.days_per_week)
  // Gone from the queue means the server has it (or the entry was deleted): nothing left to say.
  const queued = useWorkoutOutbox((s) => s.entries.some((e) => e.client_id === finish.clientId))
  const { exercises, sets, planned, minutes, share } = finish.recap
  const { picked, pick } = usePickedDay([finish.day], todayStr())
  const thisWeek = useWeekDays([...(finish.trained ?? []), finish.day], daysPerWeek)
  const next = picked || suggestNextDay(thisWeek, finish.day)
  const [picking, setPicking] = useState(false)
  // A workout left open for days ends in the past; its next one does not.
  const dayAfter = addDays(finish.day, 1)
  const from = dayAfter > todayStr() ? dayAfter : todayStr()
  // The plan page counts its days and Home names them: someone new reads both here.
  const newLifter = useSettingsStore((s) => lifterStage(s.settings.experience, finish.first ? 1 : null).newLifter)
  const nextName = (newLifter && finish.nextDayNumber ? namedDay(t, finish.nextDayNumber, finish.nextDayName) : finish.nextDayName) || t('workouts.finished.nextWorkout')
  // Which of the pages after the first workout is up; none before Done.
  const [step, setStep] = useState(-1)
  const pages = useAfterPages(after, finish.first)
  const { less } = useGymMotion()
  const { height, width: windowWidth } = useWindowDimensions()
  const { top: notch } = useSafeAreaInsets()
  const bests = useBestCount(finish)
  const week = useWholeWeek(finish)
  const { first, name } = finish

  // An upload that lands while this is open brings its suggestions with it. They are said here, so
  // the toast it left for the Workouts list goes.
  const outcome = useWorkoutOutcome((s) => s.outcome)
  useEffect(() => {
    if (outcome?.kind !== 'saved') return
    // Another workout's upload can land while this page is open: its bests are not this one's.
    if (outcome.clientId === finish.clientId) useFinished.getState().answered(outcome)
    useWorkoutOutcome.getState().clear()
  }, [outcome, finish.clientId])
  const tipsLeft = useSuggestionsLeft()
  // A first workout has its numbers filled in next time anyway: nothing to check yet.
  const review = tipsLeft !== 0 && !first && finish.progression && finish.progression.count > 0 ? finish.progression : null

  // Rows under the fold are cut at the shelf, so the rack takes less height until the page fits.
  const full = rackSize({ wide: false, short: height < 700 })
  const [shrink, setShrink] = useState(0)
  const room = useRef(0)
  const fit = (content: number) => {
    if (room.current > 0) setShrink((by) => Math.max(0, Math.min(full.stack - LEAST_STACK, by + Math.ceil(content - room.current))))
  }

  const [stack] = useState(() => stacked(finish))
  const short = height < 700
  const heroH = short ? Math.round(height * 0.25) : Math.min(370, Math.round(height * 0.38))
  const heroW = Math.min(windowWidth - 40, 440)
  // With less movement it stands there finished, and so do its words.
  const [landed, setLanded] = useState(!stack?.drops || less)
  // What it says comes with the plate, and comes also when the plate was stopped on its way.
  useEffect(() => {
    if (landed) return
    const timer = setTimeout(() => setLanded(true), STACK_MOTION.latestMs)
    return () => clearTimeout(timer)
  }, [landed])
  // The bar waits for him: for the plate he stands on, or for his lift.
  const [ready, setReady] = useState(false)
  const lifted = useCallback(() => setReady(true), [])
  useEffect(() => {
    if (less || ready) return
    const timer = setTimeout(() => setReady(true), stack && landed ? FINISH_BAR.waitMs : FINISH_BAR.latestMs)
    return () => clearTimeout(timer)
  }, [less, ready, landed, stack])
  const [nod, setNod] = useState(0)
  // After the cheer, and only where every set was done as asked: the visit's one joke.
  const [told, setTold] = useState<Play | null>(null)
  const missed = finish.recap.missed
  useEffect(() => {
    if (missed) spendJoke()
    if (missed || !stack || !landed || less) return
    const timer = setTimeout(() => {
      const joke = takeJoke('mascotBuddy')
      if (!joke) return
      AccessibilityInfo.announceForAccessibility(t('mascot.joke'))
      setTold({ ...CHEER, key: 'joke', joke })
    }, AFTER_CHEER_MS)
    return () => clearTimeout(timer)
  }, [missed, stack, landed, less, t])
  const saidStyle = useAnimatedStyle(() => ({ opacity: withTiming(landed ? 1 : 0, { duration: STACK_MOTION.fadeMs, reduceMotion: FADE_ALWAYS }) }), [landed])
  const gear = useHomeGear()
  const drive = useDrive()
  const falling = useFalling()
  const done = () => router.dismissTo('/')
  const popup = useFinishPopup(finish, done)
  const onward = () => {
    if (step + 1 < pages.settle().length) setStep(step + 1)
    else if (!popup.ask()) done()
  }
  // Over Home, so Back from the plan lands there and not on this screen.
  const openReview = (programId: number) => {
    done()
    router.navigate(`/programs/${programId}`)
  }

  const up = pages.at(step)
  if (up) return <up.Page key={up.key} onDone={onward} />

  return (
    <LayerContext.Provider value={OPENS}>
      <AuthFrame hero>
        {stack ? null : <FallingBar falling={falling} />}
        {/* Up to the edge of the screen, so the plate comes in from above it. */}
        <ScrollView testID="finish-scroll" onLayout={(e) => { room.current = e.nativeEvent.layout.height }} onContentSizeChange={(_w, content) => fit(content)} className="flex-1" style={stack ? [edgeBleed.style, { marginTop: -notch }] : undefined} showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, paddingTop: stack ? notch : 28, paddingHorizontal: stack ? edgeBleed.pad : 0, paddingBottom: 16 }}>
          {stack ? (
            <View className={short ? 'mb-1 items-center' : 'mb-4 items-center'} style={{ zIndex: 1 }}>
              <StackFigure id="finish" both plates={stack.plates} box={{ width: heroW, height: heroH, cx: heroW * 0.45, most: short ? 90 : 132 }} pose="mascotBuddy" gear={gear} drop={stack.drops} still={less} nod={nod} onLand={() => setLanded(true)} play={told ?? (landed ? CHEER : null)} label={t('stack.figure', { count: stack.plates })} />
            </View>
          ) : <MascotLift drive={drive} falling={falling} onUp={lifted} nod={nod} />}
          <Arrive at={0}><Driven drive={drive} share={1} swells>
            <Animated.View style={saidStyle}>
            <AppText variant="title" headingLevel={1} className={stack && short ? 'mt-1 text-center text-[24px] leading-[29px]' : 'mt-3 text-center text-[32px] leading-[38px]'} style={{ letterSpacing: -0.6 }}>
              {share === 'some' ? t('workouts.finished.titleStart') : stack?.is.last && stack.is.last !== stack.was.last ? t('stack.passed', { thing: t(`stack.things.${stack.is.last.key}`) }) : stack?.drops ? t(stack.plates === 1 ? 'stack.first' : 'stack.higher') : first ? t('workouts.finished.title') : t('workouts.finished.named', { name })}
            </AppText>
            </Animated.View>
          </Driven></Arrive>
          <Arrive at={1}><Driven drive={drive} share={0.75}>
            {stack ? (
              // Read out only as it ends.
              <AppText {...(landed ? {} : HIDDEN)} testID="stack-count" variant="bodySemibold" className="mt-1.5 text-center leading-[22px]" style={{ fontVariant: ['tabular-nums'] }}>
                {landed || stack.plates > 1 ? t('stack.count', { count: landed ? stack.plates : stack.plates - 1 }) : ' '}
              </AppText>
            ) : null}
            {share !== 'all' ? (
              <AppText variant="body" color="secondary" className="mt-1.5 text-center leading-[22px]">
                {t('workouts.finished.partial', { done: formatNumber(sets), ...countParams(planned) })}
              </AppText>
            ) : null}
            {/* A first workout says the next one on its own card, and that it waits, under it. */}
            {!first && queued ? (
              <View role="status" testID="finish-queued"><AppText variant="body" color="secondary" className="mt-1.5 text-center leading-[22px]">{words.finished}</AppText></View>
            ) : !first && finish.nextDayName ? (
              <View testID="finish-next"><AppText variant="body" color="secondary" className="mt-1.5 text-center leading-[22px]">{nextWhen(next, todayStr(), finish.nextDayName, t)}</AppText></View>
            ) : null}
            <View className={stack && short ? 'mt-1' : short ? 'mt-2' : 'mt-3'}>
              <FinishBar plates={finish.plates} go={ready} still={less} width={heroW} onLast={() => setNod((n) => n + 1)} />
            </View>
            <View className={`${stack && short ? 'mt-1 py-1.5' : short ? 'mt-2 py-2' : 'mt-3 py-3'} flex-row border-y border-surface-border`}>
              {first || bests === null ? <Stat value={formatNumber(exercises)} label={t('workouts.finished.exercises', { count: exercises })} /> : null}
              <Stat value={formatNumber(sets)} label={t('workouts.finished.sets', { count: sets })} />
              <Stat value={minutes > 0 ? formatNumber(minutes, { decimals: 0, grouped: true }) : t('workouts.finished.underOne')} label={t('workouts.finished.minutes', { count: Math.max(1, minutes) })} />
              {!first && bests !== null ? <Stat value={formatNumber(bests)} label={t('workouts.finished.bests', { count: bests })} /> : null}
            </View>
          </Driven></Arrive>
          <Arrive at={2}><Driven drive={drive} share={0.5}>
            {!first ? (
              <View className={short ? 'mt-2' : 'mt-5'}>
                {stack && finish.trained ? <WeeksLine weeks={weeksOf(finish.weeksHeld, [...finish.trained, finish.day], finish.day, daysPerWeek)} /> : null}
                {/* A short screen has no height for the rack under the bar: its shelf was cut off. */}
                {stack || short
                  ? <WeekRow days={week.map((d) => (d.day === finish.day ? { ...d, queued, workoutId: undefined } : d))} today={finish.day} since={finish.trained?.reduce((a, d) => (a < d ? a : d), finish.day) ?? finish.day} />
                  : <Rack days={week.map((d) => (d.day === finish.day ? { ...d, queued, workoutId: undefined } : d))} today={finish.day} size={{ height: full.height - shrink, stack: full.stack - shrink }} drop={!less} />}
              </View>
            ) : next ? (
              <View className={`${CARD} mt-3.5 p-4`} testID="finish-next">
                <AppText variant="caption" color="secondary" className="font-sans-bold">{t('workouts.finished.next')}</AppText>
                <View className="mt-1 flex-row flex-wrap items-center justify-between gap-x-3">
                  <AppText variant="heading" headingLevel={2} className="shrink text-[19px] leading-[25px]">{nextName}</AppText>
                  <Pressable
                    testID="finish-pick-day"
                    onPress={() => setPicking(true)}
                    accessibilityRole="button"
                    accessibilityLabel={t('workouts.finished.changeDay', { day: upcomingDayLabel(next) })}
                    className={`min-h-[44px] flex-row items-center gap-2 ${PRESS.control} ${interactive('hover:opacity-80')}`}
                  >
                    <AppText variant="bodySemibold">{sentenceCase(upcomingDayLabel(next))}</AppText>
                    <AppText variant="bodySemibold" style={{ color: accent }}>{t('workouts.finished.change')}</AppText>
                  </Pressable>
                </View>
                {finish.weighted ? <AppText variant="caption" color="secondary" className="mt-0.5 text-[13px] leading-[19px]">{t('workouts.finished.nextTime')}</AppText> : null}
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
          <Button size="pill" title={t('common.done')} onPress={onward} />
        </View>
        <PickDaySheet open={picking} from={from} onPick={pick} onClose={() => setPicking(false)} />
        {popup.sheet}
      </AuthFrame>
    </LayerContext.Provider>
  )
}

// The pages after a first workout. Those with `due` are asked while the finish page is up; `settle`, at
// Done, fixes which there are, so a late yes puts no page in front of anybody.
function useAfterPages(after: readonly AfterFirstWorkoutStep[], first: boolean) {
  const yes = useRef(new Set<string>())
  const [settled, setSettled] = useState<readonly AfterFirstWorkoutStep[] | null>(null)
  useEffect(() => {
    if (!first) return
    for (const { key, due } of after) due?.().then((is) => { if (is) yes.current.add(key) }, () => {})
    // Asked once for a finish page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first])
  const settle = () => {
    const pages = settled ?? (first ? after.filter((s) => !s.due || yes.current.has(s.key)) : [])
    if (!settled) setSettled(pages)
    return pages
  }
  return { settle, at: (step: number) => settled?.[step] }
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
    client.workoutAPI.list({ limit: WEEK_WORKOUTS }).then((ws) => fill(Array.isArray(ws) ? ws : []), () => fill([]))
    return () => { gone = true }
  }, [day])
  return week
}

// After every finished workout: what was done, the week with it on, and what comes next. All of it was
// on the phone already, so it never waits for the server.
const CHEER: Play = { move: 'cheer', key: 'finish' }
/** The cheer and its turns are over by then, with a breath after. */
const AFTER_CHEER_MS = 3000

export function FinishScreen({ after = AFTER_FIRST_WORKOUT }: { after?: readonly AfterFirstWorkoutStep[] }) {
  const finish = useFinished((s) => s.finish)
  const clientId = finish?.clientId
  // This page is over the workout now, so the workout can go. Never one that was started since.
  useEffect(() => {
    const { session, cancelSession } = useWorkoutSession.getState()
    if (clientId && session?.client_id === clientId) cancelSession()
  }, [clientId])
  useEffect(() => () => useFinished.getState().clear(), [])
  if (!finish) return <Redirect href="/" />
  return <Page finish={finish} after={after} />
}
