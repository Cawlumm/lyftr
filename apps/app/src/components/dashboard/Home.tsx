import { useCallback, useEffect, useRef, useState } from 'react'
import { Platform, Pressable, RefreshControl, ScrollView, Text, useWindowDimensions, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import {
  displayWeight, latestWeighIn, mergePendingWeights, formatDate, formatElapsed, formatNumber,
  dayNumber, sessionTitle, todayStr, upcomingDayLabel, uiMessage, useElapsedSeconds, useTranslation, weightShort, workoutDay,
  rowOfWorkout, ownServerUrl, type Program,
} from '@lyftr/shared'
import { AppText, Button, ErrorState, Screen, Toast } from '../ui'
import { edgeBleed } from '../ui/ContentColumn'
import { Apple, CloudOff, Scale, Settings } from '../ui/icons'
import { interactive, PRESS } from '../ui/interaction'
import { LastWorkout } from '../train/LastWorkout'
import { HomeLifts } from './HomeLifts'
import { useTabBarInset } from '../shell/barLayout'
import { useYearReviewBanner, YearReviewBanner } from '../yearReview/YearReviewBanner'
import { phoneOffered, useAuthStore, useSettingsStore, useWorkoutSession, useServerStore } from '../../lib/lyftr'
import { useClockStart } from '../../lib/useLookFirst'
import { useFoodNotice } from '../../lib/addFood'
import { FoodToast } from '../food/FoodToast'
import { haptic } from '../../lib/haptics'
import { pendingAsWorkout, useCurrentServerUrl, useLogUploads } from '../../lib/pendingUploads'
import { startProgramDay } from '../../lib/startProgramDay'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { daySize, namedDay, numberedDay } from '../../lib/daySize'
import { usePickedDay } from '../../lib/pickedDay'
import { keepDaysTrained, keepWeek } from '../../lib/weekOnPhone'
import { useMotion } from '../../lib/useMotion'
import { weekLine } from '../../lib/weekLine'
import { openingDone } from '../../lib/opening'
import { useDisplayUnit } from '../../lib/useUnitKnown'
import { useTheme } from '../../theme/useTheme'
import { DashboardSkeleton } from './DashboardSkeleton'
import { PickDaySheet } from './PickDaySheet'
import { HomeHero, type HeroButton } from './HomeHero'
import { FigureLine, MissingLine, TrackHalves, TrackLine } from './HomeLines'
import { homeNext, type HomeNext } from './homeNext'
import { QuickWeighInSheet } from './QuickWeighInSheet'
import { LitLine } from '../ui/LitLine'
import { useLineInSight } from '../../hooks/useLineInSight'
import { reached } from '../stack/heights'
import { heightFor } from '../stack/stage'
import { IDLE, useGreeting } from '../mascot'
import { StackFigure } from '../stack/StackFigure'
import { WeekRow } from '../stack/WeekRow'
import { WeeksLine, weeksOf } from '../stack/WeeksLine'
import { platesOf, useOlderDays } from '../stack/useStack'
import { STACK_MOTION, WEEK_DROP } from '../../theme/lyftrMotion'
import { useBuildPlan } from './useBuildPlan'
import { hasFood, useHomeData } from './useHomeData'
import { useChosenTargets } from '../food/useTargets'
import { useArriving } from './useArriving'
import { useQueuedWorkouts } from './useQueuedWorkouts'
import { daySummary, homeDay, rackWeek, nextWhen, WEEK_WORKOUTS } from './week'
import { useOnPhone, useQueuedWords } from '../../lib/onPhone'
import { fit } from '../../shop/fit'
import { useHomeGear, useHomeGoal } from '../../shop/goals'
import { useBackupDue } from './useBackupDue'
import { BackupReminder } from './BackupReminder'
import { SampleLine } from './SampleLine'

// Fixed for the life of the app, so the hooks keep their order.
const useHomeWeek = fit ? fit.useHomeWeek : (programs: Program[]) => ({ programs, note: null, perWeek: (stored: number | undefined) => stored })

const open = (href: string) => { haptic.select(); router.navigate(href as never) }

// The running workout's sets as one string, so Home redraws when a set is ticked and not on every
// keystroke in the workout above it.
const livePlates = (s: ReturnType<typeof useWorkoutSession.getState>) =>
  s.session
    ? s.session.exercises.map((e) => {
      const sets = e.sets.filter((set) => !set.is_warmup)
      return `${sets.length}:${sets.filter((set) => set.completed).length}`
    }).join(',')
    : null

const asPlan = (next: HomeNext) => (next.kind === 'plan' ? next : null)

// The live button's clock ticks on its own.
function useBackTo(name: string | null): string {
  const { t } = useTranslation()
  const elapsed = useElapsedSeconds(useClockStart())
  return name === null ? '' : t('home.day.back', { name, time: formatElapsed(elapsed) })
}

// The running workout's day of the plan, by its number too while everything is still new.
function useLiveName(next: HomeNext, programs: Program[], fresh: boolean): string {
  const { t } = useTranslation()
  const programId = useWorkoutSession((s) => s.session?.program_id)
  const dayId = useWorkoutSession((s) => s.session?.program_day_id)
  if (next.kind !== 'live') return ''
  const program = fresh ? programs.find((p) => p.id === programId) : undefined
  const day = program?.days?.find((d) => d.id === dayId)
  return program && day && !('covers' in day) ? namedDay(t, dayNumber(program, day), next.name) : next.name
}

type Acts = { build: ReturnType<typeof useBuildPlan>; liveName: string; picked: string; onPickDay: () => void }

// The words, the button and the quiet way out, for each thing Home can be about.
function useHero(next: HomeNext, trained: string[], daysPerWeek: number | undefined, { build, liveName, picked, onPickDay }: Acts) {
  const { t } = useTranslation()
  const today = todayStr()
  const backTo = useBackTo(next.kind === 'live' ? next.name : null)
  const liveSummary = useWorkoutSession((s) => (s.session ? [s.session.exercises.length, s.session.exercises.reduce((n, e) => n + e.sets.filter((set) => !set.is_warmup).length, 0)].join(':') : ''))
  const other = { title: t('home.next.other'), onPress: () => open('/workouts/start') }
  const counts = (exercises: number, sets: number) => ({ exercises: t('common.count.exercises', { count: exercises }), sets: t('common.count.sets', { count: sets }) })

  switch (next.kind) {
    case 'live': {
      const [exercises, sets] = liveSummary.split(':').map(Number)
      return {
        title: liveName,
        sub: t('home.day.counts', counts(exercises || 0, sets || 0)),
        // No way on to another start from here: this one is running.
        main: { title: backTo, play: true, onPress: () => { haptic.commit(); router.navigate('/workouts/active') } } as HeroButton,
      }
    }
    case 'plan': {
      const { program, day, name } = next
      const start = () => { haptic.commit(); startProgramDay(program, day); router.navigate('/workouts/active') }
      const summary = daySummary(next)
      const words = counts(summary.exercises, summary.sets)
      const state = homeDay({ trained, daysPerWeek, today, picked })
      if (state.mode === 'first') {
        const number = dayNumber(program, day)
        const what = daySize(t, day)
        const size = { size: name && name !== numberedDay(t, number) ? t('home.first.named', { name, size: what }) : what, first: summary.first }
        return {
          title: t('home.first.title', { number }),
          sub: picked ? t('home.first.on', { ...size, day: upcomingDayLabel(picked) }) : t('home.first.size', size),
          main: { title: t('home.first.start', { number }), play: true, onPress: start } as HeroButton,
          quiet: { title: t(picked ? 'home.first.pickOther' : 'home.first.pick'), onPress: onPickDay },
          also: { title: t('home.first.plan'), onPress: () => open(`/programs/${program.id}`) },
        }
      }
      if (!('on' in state)) {
        return {
          title: name,
          sub: summary.first ? t('home.day.summary', { ...words, first: summary.first }) : t('home.day.counts', words),
          main: { title: t('home.day.start', { name }), play: true, onPress: start } as HeroButton,
          quiet: other,
        }
      }
      const when = nextWhen(state.on, today, name, t)
      if (state.mode === 'weekDone') {
        return {
          title: t('home.day.weekDone', { count: state.count }),
          sub: when,
          main: { title: t('home.day.extra'), outline: true, onPress: () => open('/workouts/start') } as HeroButton,
        }
      }
      return {
        title: t(state.mode === 'dayOff' ? 'home.day.off' : 'home.day.done'),
        sub: when,
        main: { title: t('home.day.anyway'), outline: true, onPress: start } as HeroButton,
        buddy: state.mode === 'dayOff',
      }
    }
    case 'build':
      return {
        title: t('home.build.title'),
        sub: t(next.assumed ? 'home.build.hintAssumed' : 'home.build.hint'),
        main: { title: t(build.error ? 'common.tryAgain' : 'home.build.start'), busy: build.busy, busyTitle: t('home.build.busy'), onPress: () => { haptic.commit(); void build.run() } } as HeroButton,
        quiet: { ...other, disabled: build.busy },
        error: build.error,
      }
    case 'free':
    case 'failed':
      return {
        title: t('home.next.freeTitle'),
        sub: t('home.next.freeHint'),
        main: { title: t('home.next.freeStart'), play: true, onPress: () => { haptic.commit(); router.navigate('/workouts/start') } } as HeroButton,
        quiet: next.kind === 'failed' ? undefined : next.canBuild
          ? { title: t(build.busy ? 'home.build.busy' : build.error ? 'common.tryAgain' : 'home.build.start'), disabled: build.busy, onPress: () => { haptic.select(); void build.run() } }
          : { title: t('home.next.browse'), onPress: () => open('/programs') },
        error: build.error,
      }
  }
}

// Home: the date, the day's name and what it holds, the week as a rack of plates, one button, and a
// line each for food and body weight.
export function Home() {
  const { t } = useTranslation()
  const words = useQueuedWords()
  const onPhone = useOnPhone()
  // The hosted service is not theirs to set up: its address is never shown or changed.
  const hosted = useServerStore((s) => s.cloudOffered && s.choice !== 'self' && !ownServerUrl(s))
  const { accent, colors } = useTheme()
  const data = useHomeData()
  const chosen = useChosenTargets()
  const { now, workouts, programs: plans, food, ateLately, weightLogs, missing } = data
  const { programs, note: weekNote, perWeek } = useHomeWeek(plans)
  const barInset = useTabBarInset()
  const settings = useSettingsStore((s) => s.settings)
  const unit = useDisplayUnit()
  const wUnit = weightShort(unit)
  const workingOut = useWorkoutSession((s) => !!s.session)
  const sessionName = useWorkoutSession((s) => (s.session ? sessionTitle(s.session) : null))
  const plates = useWorkoutSession(livePlates)
  const serverUrl = useCurrentServerUrl()
  const queued = useQueuedWorkouts(workouts, data.load)
  const uploads = useLogUploads()
  const userId = useAuthStore((s) => s.user?.id)
  const demo = useServerStore((s) => s.demo)
  const pendingFood = uploads.some((e) => e.kind === 'food.log' && e.server_url === serverUrl)
  const yearReview = useYearReviewBanner()
  const geared = useHomeGear()
  // An Undo of food added from here: the day's figures are read again.
  const taken = useFoodNotice((s) => s.changed)
  const seenTaken = useRef(taken)
  const reread = data.load
  useEffect(() => {
    if (seenTaken.current === taken) return
    seenTaken.current = taken
    reread().catch(() => {})
  }, [taken, reread])
  const { lg } = useBreakpoint()
  const { height: windowHeight } = useWindowDimensions()
  const wide = Platform.OS === 'web' && lg
  const { reduced } = useMotion()
  const [sheetOpen, setSheetOpen] = useState(false)
  const weighLine = useLineInSight(sheetOpen)
  // A weigh-in that got no answer in time is on the phone: say so where the sheet closed.
  const [queuedToast, setQueuedToast] = useState(false)
  const build = useBuildPlan(data.addProgram)

  // Workouts still waiting to upload count here: they were done, whatever the server knows.
  const waiting = queued.map(pendingAsWorkout)
  const today = todayStr()
  const trained = [...workouts, ...waiting].map(workoutDay)
  const next = homeNext({ sessionName, programs, programsMissing: !!missing.programs, queued: queued.map((e) => e.payload), trained, settings })
  const { picked, pick } = usePickedDay(trained, today)
  const [picking, setPicking] = useState(false)
  const daysPerWeek = perWeek(settings.days_per_week)
  const liveName = useLiveName(next, programs, trained.length === 0)
  const hero = useHero(next, trained, daysPerWeek, { build, liveName, picked, onPickDay: () => { haptic.select(); setPicking(true) } })
  const backupDue = useBackupDue(onPhone)
  // One extra thing at a time: these come before the goal plans' invitation.
  const extra = yearReview.show || backupDue !== false || (Array.isArray(weekNote) ? weekNote.length > 0 : !!weekNote)
  const goal = useHomeGoal({ dayOff: !!hero.buddy, busy: extra, rest: hero.sub })
  const shownHero = goal.takeover ? { ...hero, ...goal.takeover, buddy: false, also: undefined, error: undefined } : hero

  const liveSets = plates === null ? null : {
    groups: plates.split(',').filter(Boolean).map((p) => Number(p.split(':')[0])),
    filled: plates.split(',').filter(Boolean).map((p) => Number(p.split(':')[1])),
  }
  const days = rackWeek({
    today, listed: workouts, queued: waiting, daysPerWeek, picked, live: liveSets,
    plan: asPlan(next),
  })

  const loaded = !data.loading
  const older = useOlderDays(workouts, workouts.length >= WEEK_WORKOUTS, userId)
  const knows = older !== null
  const everTrained = older ? [...trained, ...older] : trained
  const plateCount = platesOf(everTrained, today)
  // The first open of a day: he wakes, or waves after a long gap. Not before the past is known.
  const hello = useGreeting(today, knows && loaded ? everTrained.reduce<string | null>((latest, d) => (!latest || d > latest ? d : latest), null) : undefined)
  // A workout finished since this page was last seen: the numbers are the new ones from the first
  // frame, its plate drops onto its day, and he hops as it lands.
  const [hop, setHop] = useState(0)
  const shownPlates = useRef<number | null>(null)
  const arriving = useArriving(days, loaded && !data.error)
  const trainedKey = [...new Set(everTrained)].join()
  useFocusEffect(useCallback(() => {
    if (!loaded || !knows) return
    const before = shownPlates.current
    if (before === null || plateCount <= before) { shownPlates.current = plateCount; return }
    const id = setTimeout(() => { shownPlates.current = plateCount; setHop((h) => h + 1) }, STACK_MOTION.home.waitMs + WEEK_DROP.landMs)
    return () => clearTimeout(id)
  }, [loaded, knows, plateCount]))
  // A failed load knows no days, and must not take away the ones that are held.
  const keepsDays = loaded && knows && !data.error
  useEffect(() => {
    if (keepsDays && userId !== undefined) void keepDaysTrained({ user_id: userId, server_url: serverUrl }, trainedKey ? trainedKey.split(',') : [])
  }, [keepsDays, trainedKey, userId, serverUrl])
  // For the page after a workout, which may have no signal to ask again.
  // A running workout is left out of what is kept: the rest of the week still belongs there.
  const week = !loaded || data.error ? '' : JSON.stringify(!liveSets ? days : rackWeek({
    today, listed: workouts, queued: waiting, daysPerWeek, picked,
    plan: asPlan(homeNext({ sessionName: null, programs, programsMissing: !!missing.programs, queued: queued.map((e) => e.payload), trained, settings })),
  }))
  useEffect(() => {
    if (week && userId !== undefined) void keepWeek({ user_id: userId, server_url: serverUrl }, JSON.parse(week))
  }, [week, userId, serverUrl])

  const failed = !data.loading && !!data.error
  useEffect(() => { if (failed) openingDone() }, [failed])

  if (data.loading || yearReview.pending) return <DashboardSkeleton />

  if (data.error) {
    // Every part here is another request's answer, so a failed load has no honest partial view.
    return (
      <Screen>
        <ErrorState
          size="page"
          title={t('home.loadFailed')}
          message={uiMessage(data.error)}
          onRetry={data.retry}
          // The plate in the tab bar is not on Home, so without this a running workout has no way back.
          secondary={workingOut ? <Button variant="secondary" title={t('workouts.page.backToRunning')} onPress={() => router.navigate('/workouts/active')} />
            : onPhone || hosted ? undefined : <Button variant="secondary" title={t('server.settingsTitle')} onPress={() => router.navigate('/settings')} />}
        />
      </Screen>
    )
  }

  const foodHidden = !!settings.food_hidden
  const weightHidden = !!settings.weight_hidden
  const tracksFood = !!missing.food || pendingFood || ateLately || hasFood(food) || Object.keys(chosen).length > 0
  const tracksWeight = !!missing.weight || weightLogs.length > 0
  const calories = formatNumber(Math.round(food.total_calories), { decimals: 0, grouped: true })
  const target = chosen.calorie_target
  const left = Math.round((target ?? 0) - food.total_calories)
  // A target nobody chose is not theirs, so nothing is "left" of it.
  const caloriesNote = target
    ? t(left < 0 ? 'home.line.over' : 'home.line.left', { amount: formatNumber(Math.abs(left), { decimals: 0, grouped: true }) })
    : t('common.day.today')
  // What waits on this phone counts as weighed, so a second one today is asked about.
  const latest = latestWeighIn(mergePendingWeights([], uploads, serverUrl, userId ?? -1).pending, weightLogs[0])
  const weight = latest && unit ? formatNumber(displayWeight(latest.weight, unit)) : '–'
  const weightNote = weekLine(weightLogs, unit, t) ?? undefined

  const logFood = () => open('/nutrition/log')
  const weigh = () => { haptic.select(); setSheetOpen(true) }
  // Under the goal strip the two ways to start tracking share one row, so the button keeps its place.
  const halves = !!goal.strip && !foodHidden && !weightHidden && !missing.food && !tracksFood && !missing.weight && !tracksWeight
  const lines = (
    <View>
      {missing.programs ? <MissingLine text={t('home.missing.programs')} retry={t('common.tryAgain')} onRetry={data.onRefresh} /> : null}
      {halves ? <TrackHalves items={[{ icon: Apple, title: t('home.track.food'), onPress: logFood }, { icon: Scale, title: t('home.track.weight'), onPress: weigh }]} /> : null}
      {foodHidden || halves ? null : missing.food ? <MissingLine text={t('home.missing.food')} retry={t('common.tryAgain')} onRetry={data.onRefresh} />
        : tracksFood ? (
          <FigureLine
            value={calories}
            unit={t('home.line.kcal')}
            note={caloriesNote}
            label={`${t('home.kpi.calories')}: ${calories}. ${caloriesNote}`}
            href="/nutrition"
            onOpen={() => open('/nutrition')}
            add={{ label: t('home.track.logFood'), onPress: logFood }}
          />
        ) : <TrackLine icon={Apple} title={t('home.track.food')} onPress={logFood} />}
      {halves || weightHidden ? null : missing.weight ? <MissingLine text={t('home.missing.weight')} retry={t('common.tryAgain')} onRetry={data.onRefresh} />
        : tracksWeight ? (
          <View ref={weighLine.lineRef} collapsable={false}>
            <LitLine active={sheetOpen}>
              <FigureLine
                value={weight}
                unit={wUnit}
                note={weightNote}
                label={[`${t('home.weight.title')}: ${weight} ${wUnit}`, weightNote].filter(Boolean).join('. ')}
                href="/weight"
                onOpen={() => open('/weight')}
                add={{ label: t('home.weight.logAria'), onPress: () => { haptic.select(); setSheetOpen(true) } }}
              />
  </LitLine>
          </View>
        ) : <TrackLine icon={Scale} title={t('home.track.weight')} onPress={weigh} />}
      {onPhone ? <BackupReminder /> : null}
    </View>
  )

  // The year's banner takes a phone's height from the button, so with it more phones count as short.
  const low = windowHeight < (yearReview.show ? 800 : 700)
  // The smallest phones: what comes next on the climb would push the button under the tab bar.
  const tiny = windowHeight < 600
  const towerW = low ? 130 : 176
  // With no plan and no workout there is nothing to climb yet: he stands there himself, and whole.
  const alone = plateCount === 0 && next.kind !== 'plan' && next.kind !== 'live'
  const most = alone ? (low ? 100 : 140) : tiny ? 60 : low ? 80 : 104
  const { next: upNext, more } = reached(plateCount)
  // He rests on a day off and waves on a day that is done.
  const pose = shownHero.buddy ? 'mascotRest' : next.kind === 'plan' && shownHero.main.outline ? 'mascotBuddy' : 'mascotLookup'
  const tower = {
    low,
    alone,
    line: plateCount && older ? t('stack.count', { count: plateCount }) : '',
    ahead: !upNext || !older || tiny ? undefined : upNext.key === 'step' ? t('stack.nextStep', { count: more }) : t('stack.next', { count: more, thing: t(`stack.things.${upNext.key}`) }),
    node: older ? (
      <StackFigure
        id="home" plates={plateCount} alone={alone} box={{ width: towerW, height: heightFor(plateCount, { most, max: tiny ? 120 : low ? 164 : 270, alone }), cx: alone ? towerW / 2 : low ? 46 : 58, most }}
        pose={pose} gear={geared} hop={pose === 'mascotRest' ? 0 : hop} still={reduced} idle={pose === 'mascotRest' ? IDLE.asleep : IDLE.home} play={hello} jokes={!workingOut} label={t('stack.figure', { count: plateCount })}
        onReady={openingDone}
      />
    ) : null,
  }
  // On a short phone the button comes first: these would push it under the tab bar.
  const weeksLine = <WeeksLine weeks={knows ? weeksOf(data.weeksHeld, everTrained, today, settings.days_per_week) : null} />
  const banner = <YearReviewBanner state={yearReview} />
  const top = (
    <>
      {low ? null : banner}
      <HomeHero {...shownHero} buddy={false} tower={tower} wide={wide} rack={<>{low ? null : weeksLine}<WeekRow
        days={days} today={today} arriving={arriving}
        // Rest days are those after the first workout ever. With older ones still unread, all are.
        since={knows ? everTrained.reduce<string | undefined>((a, d) => (a && a < d ? a : d), undefined) : ''}
      /></>} />
      {low ? <>{banner}{weeksLine}</> : null}
      {weekNote}
      {goal.strip}
    </>
  )
  const last = workouts[0]

  return (
    <Screen maxWidth={wide ? 'wide' : undefined} tallSky>
      <ScrollView
        {...weighLine.scroll}
        style={edgeBleed.style}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24 + barInset + weighLine.room, paddingHorizontal: edgeBleed.pad }}
        refreshControl={<RefreshControl refreshing={data.refreshing} onRefresh={data.onRefresh} tintColor={accent} colors={[accent]} />}
      >
        <View className="min-h-[48px] flex-row items-center justify-between gap-3">
          <AppText variant="bodySemibold" color="secondary" className="min-w-0 flex-1">{formatDate(now, 'weekdayMonthDayLong')}</AppText>
          {/* The wide window's sidebar has its user menu for this. */}
          {wide ? null : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('nav.settings')}
              onPress={() => open('/settings')}
              className={`-mr-2.5 h-12 w-12 items-center justify-center rounded-full ${PRESS.control} ${interactive('hover:opacity-80')}`}
            >
              <Settings size={26} color={colors.txPrimary} strokeWidth={1.9} />
            </Pressable>
          )}
        </View>
        {demo && phoneOffered ? <SampleLine /> : demo ? <AppText variant="caption" color="secondary">{t('home.demo')}</AppText> : null}
        {wide ? (
          <View className="flex-row items-start gap-14">
            <View className="min-w-0 flex-1">{top}</View>
            <View className="min-w-0 flex-1">
              <AppText variant="heading">{t('common.day.today')}</AppText>
              {lines}
              <LastWorkout
                row={last ? rowOfWorkout(last) : null} unit={wUnit} error="" onRetry={data.onRefresh}
                onDeleted={() => { data.load().catch(() => {}) }}
              />
              <View className="mt-6">
                <HomeLifts unit={unit} figures={!shownHero.buddy} />
              </View>
            </View>
          </View>
        ) : (
          <>
            {top}
            {lines}
          </>
        )}
      </ScrollView>

      <PickDaySheet open={picking} from={today} onPick={pick} onClose={() => setPicking(false)} />
      <QuickWeighInSheet
        open={sheetOpen}
        lastValue={unit && latest ? displayWeight(latest.weight, unit) : null}
        lastLog={latest ?? null}
        recent={weightLogs.map((w) => w.weight)}
        onClose={() => setSheetOpen(false)}
        onHeight={weighLine.onSheetHeight}
        onQueued={() => setQueuedToast(true)}
        onSuccess={data.addWeight}
      />
      {queuedToast ? null : <FoodToast />}
      {queuedToast ? (
        <Toast variant="default" icon={CloudOff} title={words.title} description={words.description} onDismiss={() => setQueuedToast(false)} />
      ) : null}
    </Screen>
  )
}
