import { useState } from 'react'
import { Image, Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import { router } from 'expo-router'
import {
  acceptOffer, activeSessionExercisesForDay, dayLabel, dayOffer, displayWeight, fillFromLast, formatNumber,
  formatSet, nextPlannedDay, plannedLifts, sessionTitle, shortExerciseName, todayStr, useTranslation, weightShort,
  workoutDay, type PlannedLift, type Program, type ProgramDay,
} from '@lyftr/shared'
import { AppText, Button, EmptyState, ErrorState, IconButton, interactive, linkProps, Screen, SearchField } from '../ui'
import { edgeBleed, GUTTER } from '../ui/ContentColumn'
import { BookOpen, Play, Plus } from '../ui/icons'
import { ProgramCard } from '../programs/ProgramCard'
import { ProgramsSkeleton } from '../programs/ProgramsSkeleton'
import { TrainHeader } from '../shell/TabHeader'
import { useTabBarInset } from '../shell/barLayout'
import { homeDay, nextWhen } from '../dashboard/week'
import { lastTimesNow, useBests, useLastSets, useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { usePendingUploads, pendingAsWorkout } from '../../lib/pendingUploads'
import { startProgramDay } from '../../lib/startProgramDay'
import { haptic } from '../../lib/haptics'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { useDisplayUnit } from '../../lib/useUnitKnown'
import { LastWorkout } from './LastWorkout'
import { LiftThing } from './LiftThing'
import { Round } from './Round'
import { TextLink } from './TextLink'
import { useOffer } from './useOffer'
import { usePlan } from './usePlan'

// Programs are searched once there are too many to see at once.
const SEARCH_FROM = 9
const PLATE = require('../../../assets/lift/load-2.5.webp')

// Train, Plan: everything for today stands ready, and one button starts it.
export function Plan() {
  const { t } = useTranslation()
  const barInset = useTabBarInset()
  const { lg } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg
  const window = useWindowDimensions()
  const unit = useDisplayUnit()
  const wUnit = weightShort(unit)
  const settings = useSettingsStore((s) => s.settings)
  const sessionName = useWorkoutSession((s) => (s.session ? sessionTitle(s.session) : null))
  // Read so that "last time" arriving redraws what Start would fill in.
  useLastSets((s) => s.last)
  const bests = useBests((s) => s.bests)
  const pending = usePendingUploads()
  const { programs, recent, replace, reload, error, recentError } = usePlan()
  const offer = useOffer(replace)
  const [picked, setPicked] = useState<{ program: number; day: number } | null>(null)
  const [search, setSearch] = useState('')
  const [width, setWidth] = useState(() => window.width - GUTTER * 2)

  if (!programs && !error) return <ProgramsSkeleton />

  const header = (
    <TrainHeader
      part="plan"
      action={<IconButton icon={Plus} label={t('programs.newProgram')} variant="ghost" size="md" onPress={() => router.push('/programs/new')} />}
    />
  )
  if (!programs) {
    return (
      <Screen>
        <View className="flex-1 gap-5 py-4">
          {header}
          <ErrorState size="page" title={t('programs.list.loadFailed')} message={error} onRetry={() => { void reload() }} />
        </View>
      </Screen>
    )
  }

  const queued = pending.map((e) => e.payload)
  const next = nextPlannedDay(programs, queued)
  const program = next?.program
  const day: ProgramDay | undefined = program && picked?.program === program.id
    ? (program.days ?? []).find((d) => d.id === picked.day) ?? next!.day
    : next?.day
  const taken = offer.taken && offer.taken.dayId === day?.id ? offer.taken : null
  const shownDay = day && taken ? acceptOffer(day, taken.setIds) : day
  const fill = (d: ProgramDay) => fillFromLast(activeSessionExercisesForDay(d), lastTimesNow())
  const lifts = shownDay ? plannedLifts(fill(shownDay), taken ? plannedLifts(fill(day!)) : undefined) : []
  const waiting = day ? dayOffer(day) : null

  const today = todayStr()
  const trained = [...(recent ?? []).map((r) => r.day), ...pending.map((e) => workoutDay(pendingAsWorkout(e)))]
  const state = homeDay({ trained, daysPerWeek: settings.days_per_week, today })
  const off = day === next?.day && 'on' in state ? state : null
  const name = day ? dayLabel(day, day.order_index) : ''

  const start = () => {
    if (sessionName !== null) { router.navigate('/workouts/active'); return }
    if (!program || !shownDay) return
    haptic.commit()
    startProgramDay(program, shownDay)
    // Saved behind the workout: nothing waits for it.
    offer.flush()
    router.navigate('/workouts/active')
  }
  const button = sessionName !== null || day ? (
    <Button
      size="pill"
      icon={sessionName !== null ? undefined : Play}
      variant={off && sessionName === null ? 'secondary' : 'primary'}
      title={sessionName !== null ? t('train.back') : off ? t('home.day.anyway') : t('home.day.start', { name })}
      onPress={start}
      className="min-h-[56px]"
    />
  ) : null

  const weightText = (lbs: number) => `${formatNumber(displayWeight(lbs, wUnit), { decimals: 2 })} ${wUnit}`
  const figures = (l: PlannedLift) => {
    if (l.first) return [t('common.count.sets', { count: l.sets }), formatSet(l.first, { unit: wUnit, t: t as never })]
    return [l.reps === null ? t('common.count.sets', { count: l.sets }) : t('train.lift', { sets: l.sets, reps: l.reps }), l.weight && wUnit ? weightText(l.weight) : '']
  }
  const liftRow = (l: PlannedLift, i: number) => {
    const [amount, weight] = figures(l)
    const href = `/workouts/exercise/${l.exerciseId}`
    const was = l.was !== undefined && wUnit ? weightText(l.was) : ''
    return (
      <Pressable
        key={`${l.exerciseId}:${i}`}
        {...linkProps(href, () => router.navigate(href as never))}
        accessibilityLabel={[l.name, amount, weight, was ? t('train.was', { weight: was }) : ''].filter(Boolean).join(', ')}
        className={`min-h-[64px] flex-row items-center gap-3 active:opacity-70 ${interactive('hover:opacity-85', { inset: true })}`}
      >
        <View className="-ml-2">
          <LiftThing
            equipment={l.equipment} lbs={l.weight} reps={l.reps ?? 0} unit={unit} settings={settings}
            heaviest={bests?.find((b) => b.exercise_id === l.exerciseId)?.heaviest ?? 0}
          />
        </View>
        <View className="min-w-0 flex-1">
          <AppText variant="subheading" className="text-[16.5px] leading-[20px]">{shortExerciseName(l.name)}</AppText>
          <AppText variant="bodySemibold" color="secondary" className="text-[15px]">
            {amount}
            {weight ? ' · ' : ''}
            {was ? <AppText variant="bodySemibold" color="secondary" className="text-[15px] line-through opacity-70">{was}  </AppText> : null}
            {weight}
          </AppText>
        </View>
      </Pressable>
    )
  }

  const offerLine = waiting && program && day?.id != null ? (
    <View className="mt-3 min-h-[56px] flex-row items-center gap-3 rounded-full bg-surface-muted py-1 pl-4 pr-5">
      <Image source={PLATE} accessible={false} aria-hidden style={{ width: 32, height: 44 }} resizeMode="contain" />
      <AppText variant="bodySemibold" className="min-w-0 flex-1" accessibilityLiveRegion="polite">
        {taken ? t('train.putDone')
          : waiting.more !== null && wUnit ? t('train.ready', { count: waiting.lifts, more: weightText(waiting.more) })
            : t('train.readyMore', { count: waiting.lifts })}
      </AppText>
      <TextLink
        title={t(taken ? 'train.undo' : 'train.putOn')}
        onPress={taken ? offer.undo : () => { haptic.commit(); offer.put({ programId: program.id, dayId: day.id!, setIds: waiting.setIds }) }}
      />
    </View>
  ) : null

  const workoutDays = (program?.days ?? []).filter((d) => !d.is_rest_day)
  const at = day ? workoutDays.findIndex((d) => d.id === day.id) + 1 : 0
  const others = programs.filter((p) => p.id !== program?.id)
  const found = others.filter((p) => p.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))

  const todayPart = program && day ? (
    <View>
      {sessionName !== null ? <AppText variant="bodySemibold" role="status" className="mb-2">{t('train.running', { name: sessionName })}</AppText> : null}
      <View className="flex-row flex-wrap items-center justify-between gap-x-3">
        <View className="min-w-0 flex-1">
          <AppText variant="display" headingLevel={2} className="font-display text-[34px] leading-[38px]">{name}</AppText>
          <AppText variant="body" color="secondary">
            {workoutDays.length > 1 ? t('train.nth', { at, of: workoutDays.length, program: program.name }) : program.name}
          </AppText>
        </View>
        <TextLink
          title={t('train.program')} label={`${t('train.program')}, ${program.name}`}
          link={linkProps(`/programs/${program.id}`, () => router.push(`/programs/${program.id}`))}
        />
      </View>
      {off && sessionName === null ? (
        <AppText variant="bodySemibold" className="mt-1">
          {`${t(off.mode === 'dayOff' ? 'train.dayOff' : off.mode === 'doneToday' ? 'train.doneToday' : 'train.weekDone')} ${nextWhen(off.on, today, name, t)}`}
        </AppText>
      ) : null}
      <View className="mt-1">{lifts.map(liftRow)}</View>
      {offerLine}
      {offer.error ? <AppText variant="body" color="error" role="alert" className="mt-2">{offer.error}</AppText> : null}
      {wide ? <View className="mt-4 max-w-[380px]">{button}</View> : null}
    </View>
  ) : programs.length === 0 ? (
    <EmptyState
      icon={BookOpen}
      title={t('programs.list.empty.titleNone')}
      subtitle={t('programs.list.empty.startHint')}
      action={
        <View className="gap-2">
          <Button title={t('programs.newProgram')} link={linkProps('/programs/new', () => router.push('/programs/new'))} />
          {/* A running workout has the page's own button. */}
          {sessionName === null ? <Button variant="ghost" title={t('home.next.freeStart')} onPress={() => router.navigate('/workouts/start')} /> : null}
        </View>
      }
    />
  ) : null

  const rest = (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {program && workoutDays.length > 0 && (program.days?.length ?? 0) > 1 ? (
        <View className="mt-5 gap-2">
          <AppText variant="heading">{t('train.round')}</AppText>
          <Round
            program={program} picked={day?.id} next={next?.day.id}
            onPick={(d) => { haptic.select(); setPicked({ program: program.id, day: d.id! }) }}
          />
        </View>
      ) : null}
      <LastWorkout
        row={recent ? recent[0] ?? null : undefined} unit={wUnit} width={width} bleed={!wide}
        error={recentError} onRetry={() => { void reload() }} onDeleted={() => { void reload() }}
      />
      {others.length ? (
        <View className="mt-6 gap-1">
          {program ? <AppText variant="heading">{t('train.other')}</AppText> : null}
          {programs.length >= SEARCH_FROM ? <SearchField value={search} onChangeText={setSearch} placeholder={t('programs.list.searchPlaceholder')} /> : null}
          {found.map((p: Program) => <ProgramCard key={p.id} program={p} onPress={() => router.push(`/programs/${p.id}`)} onDeleted={() => { void reload() }} />)}
          {!found.length ? <AppText variant="body" color="secondary">{t('programs.list.empty.title')}</AppText> : null}
        </View>
      ) : null}
    </View>
  )

  return (
    <Screen maxWidth={wide ? 'wide' : undefined}>
      <ScrollView
        style={edgeBleed.style}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: edgeBleed.pad, paddingBottom: (button && !wide ? 16 : 32 + barInset) }}
      >
        <View className="gap-3 pt-4">
          {header}
          {wide ? (
            <View className="flex-row items-start gap-14">
              <View className="min-w-0 flex-1">{todayPart}</View>
              <View className="min-w-0 flex-1">{rest}</View>
            </View>
          ) : (
            <View>{todayPart}{rest}</View>
          )}
        </View>
      </ScrollView>
      {button && !wide ? <View style={{ paddingTop: 8, paddingBottom: 8 + barInset }}>{button}</View> : null}
    </Screen>
  )
}
