import { useState } from 'react'
import { Image, Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import { router } from 'expo-router'
import {
  acceptOffer, activeSessionExercisesForDay, dayLabel, dayOffer, fillFromLast, nextPlannedDay, plannedLifts, sessionTitle, shortExerciseName, todayStr, useTranslation, weightShort,
  workoutDay, type PlannedLift, type Program, type ProgramDay,
} from '@lyftr/shared'
import { AppText, Button, EmptyState, ErrorState, IconButton, interactive, linkProps, Screen, SearchField } from '../ui'
import { edgeBleed } from '../ui/ContentColumn'
import { BookOpen, ChevronDown, Play, Plus } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'
import { ProgramCard } from '../programs/ProgramCard'
import { ProgramsSkeleton } from '../programs/ProgramsSkeleton'
import { TrainHeader } from '../shell/TabHeader'
import { useTabBarInset } from '../shell/barLayout'
import { homeDay } from '../dashboard/week'
import { lastTimesNow, useBests, useLastSets, useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { usePendingUploads, pendingAsWorkout } from '../../lib/pendingUploads'
import { usePickedDay } from '../../lib/pickedDay'
import { startEmptyWorkout, startProgramDay } from '../../lib/startProgramDay'
import { haptic } from '../../lib/haptics'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { useDisplayUnit, useDistanceUnit } from '../../lib/useUnitKnown'
import { EditNotices } from './EditNotices'
import { LiftThing } from './LiftThing'
import { TextLink } from './TextLink'
import { useOffer } from './useOffer'
import { liftFigures, weightText } from './words'
import { usePlan } from './usePlan'

// Programs are searched once there are too many to see at once.
const SEARCH_FROM = 9
const PLATE = require('../../../assets/lift/load-2.5.webp')

// Train, Plan: everything for today stands ready, and one button starts it.
export function Plan() {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const barInset = useTabBarInset()
  const { lg } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg
  const window = useWindowDimensions()
  const unit = useDisplayUnit()
  const wUnit = weightShort(unit)
  const dUnit = useDistanceUnit()
  const settings = useSettingsStore((s) => s.settings)
  const sessionName = useWorkoutSession((s) => (s.session ? sessionTitle(s.session) : null))
  // Read so that "last time" arriving redraws what Start would fill in.
  useLastSets((s) => s.last)
  const bests = useBests((s) => s.bests)
  const pending = usePendingUploads()
  const { programs, recent, replace, reload, error } = usePlan()
  const today = todayStr()
  const trained = [...(recent ?? []).map((r) => r.day), ...pending.map((e) => workoutDay(pendingAsWorkout(e)))]
  const { picked: chosen } = usePickedDay(trained, today)
  const offer = useOffer(replace)
  const [search, setSearch] = useState('')
  const [picking, setPicking] = useState(false)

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
  const day: ProgramDay | undefined = next?.day
  const taken = offer.taken && offer.taken.dayId === day?.id ? offer.taken : null
  const shownDay = day && taken ? acceptOffer(day, taken.setIds) : day
  const fill = (d: ProgramDay) => fillFromLast(activeSessionExercisesForDay(d), lastTimesNow())
  const lifts = shownDay ? plannedLifts(fill(shownDay), taken ? plannedLifts(fill(day!)) : undefined) : []
  const waiting = day ? dayOffer(day) : null

  const state = homeDay({ trained, daysPerWeek: settings.days_per_week, today, picked: chosen })
  const off = day && 'on' in state ? state : null
  const name = day ? dayLabel(day, day.order_index) : ''

  const start = (other?: ProgramDay) => {
    if (sessionName !== null) { router.navigate('/workouts/active'); return }
    const begun = other ?? shownDay
    if (!program || !begun) return
    haptic.commit()
    setPicking(false)
    startProgramDay(program, begun)
    // Saved behind the workout: nothing waits for it.
    offer.flush()
    router.navigate('/workouts/active')
  }
  const startEmpty = () => {
    haptic.commit()
    startEmptyWorkout()
    offer.flush()
    router.navigate('/workouts/active')
  }
  const otherDays = (program?.days ?? []).filter((d) => !d.is_rest_day && d.id !== day?.id && d.exercises.length > 0)
    .map((d) => ({ d, label: dayLabel(d, d.order_index) }))
  const button = (
    <View className="gap-1">
      {sessionName !== null || day ? (
        <Button
          size="pill"
          icon={sessionName !== null ? undefined : Play}
          variant={off && sessionName === null ? 'secondary' : 'primary'}
          title={sessionName !== null ? t('train.back') : off ? t('home.day.anyway') : t('home.day.start', { name })}
          onPress={() => start()}
          className="min-h-[56px]"
        />
      ) : null}
      {sessionName === null && otherDays.length ? (
        <>
          <Pressable
            onPress={() => setPicking(!picking)}
            accessibilityRole="button"
            accessibilityState={{ expanded: picking }}
            {...(Platform.OS === 'web' ? { 'aria-expanded': picking } : {})}
            className={`min-h-[44px] flex-row items-center justify-center gap-1 active:opacity-60 ${interactive('hover:opacity-70')}`}
          >
            <AppText variant="bodySemibold" color="secondary">{t('train.anotherDay')}</AppText>
            <ChevronDown size={18} color={colors.txSecondary} style={picking ? { transform: [{ rotate: '180deg' }] } : undefined} />
          </Pressable>
          {picking ? otherDays.map(({ d, label }) => (
            <Button key={d.id} size="pill" variant="secondary" title={t('home.day.start', { name: label })} onPress={() => start(d)} className="min-h-[44px]" />
          )) : null}
        </>
      ) : null}
      {sessionName === null ? (
        <Button size="pill" variant={day ? 'ghost' : 'secondary'} icon={Plus} title={t('train.empty')} onPress={startEmpty} className="min-h-[44px]" />
      ) : null}
    </View>
  )

  const liftRow = (l: PlannedLift, i: number) => {
    const [amount, weight] = liftFigures(l, wUnit, t as never, dUnit)
    const href = `/workouts/exercise/${l.exerciseId}`
    const was = l.was !== undefined && wUnit ? weightText(l.was, wUnit) : ''
    return (
      <Pressable
        key={`${l.exerciseId}:${i}`}
        {...linkProps(href, () => router.navigate(href as never))}
        accessibilityLabel={[l.name, amount, weight, was ? t('train.was', { weight: was }) : ''].filter(Boolean).join(', ')}
        className={`min-h-[64px] flex-row items-center gap-3 py-2 active:opacity-70 ${interactive('hover:opacity-85', { inset: true })}`}
      >
        <LiftThing
          start
          // A narrow phone gives the names the room.
          scale={window.width < 360 ? 0.72 : 1}
          picture={l.picture} lbs={l.weight} unit={unit} settings={settings}
          heaviest={bests?.find((b) => b.exercise_id === l.exerciseId)?.heaviest ?? 0}
        />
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
          : waiting.more !== null && wUnit ? t('train.ready', { count: waiting.lifts, more: weightText(waiting.more, wUnit) })
            : t('train.readyMore', { count: waiting.lifts })}
      </AppText>
      {taken?.sent ? null : (
        <TextLink
          title={t(taken ? 'train.undo' : 'train.putOn')}
          onPress={taken ? offer.undo : () => { haptic.commit(); offer.put({ programId: program.id, dayId: day.id!, setIds: waiting.setIds }) }}
        />
      )}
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
          <AppText variant="display" headingLevel={2} className="font-display text-[34px] leading-[41px]">{name}</AppText>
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
          {t(off.mode === 'dayOff' ? 'train.dayOff' : off.mode === 'doneToday' ? 'train.doneToday' : 'train.weekDone')}
        </AppText>
      ) : null}
      <View className={off && sessionName === null ? 'mt-3' : 'mt-1'}>{lifts.map(liftRow)}</View>
      {offerLine}
      {offer.error ? <AppText variant="body" color="error" role="alert" className="mt-2">{offer.error}</AppText> : null}
    </View>
  ) : programs.length === 0 ? (
    <EmptyState
      icon={BookOpen}
      pose="mascotBoard"
      title={t('programs.list.empty.titleNone')}
      subtitle={t('programs.list.empty.startHint')}
      action={<Button title={t('programs.newProgram')} link={linkProps('/programs/new', () => router.push('/programs/new'))} />}
    />
  ) : null

  const rest = others.length ? (
    <View className="mt-6 gap-1">
      {program ? <AppText variant="heading">{t('train.other')}</AppText> : null}
      {programs.length >= SEARCH_FROM ? <SearchField value={search} onChangeText={setSearch} placeholder={t('programs.list.searchPlaceholder')} /> : null}
      {found.map((p: Program) => <ProgramCard key={p.id} program={p} onPress={() => router.push(`/programs/${p.id}`)} onDeleted={() => { void reload() }} />)}
      {!found.length ? <AppText variant="body" color="secondary">{t('programs.list.empty.title')}</AppText> : null}
    </View>
  ) : null

  return (
    <Screen maxWidth={wide ? 'wide' : undefined}>
      <ScrollView
        style={edgeBleed.style}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: edgeBleed.pad, paddingBottom: wide ? 32 + barInset : 16 }}
      >
        <View className="gap-3 pt-4">
          {header}
          <EditNotices />
          {wide ? (
            <View className="flex-row items-start gap-14">
              <View className="min-w-0 flex-1">
                {todayPart}
                <View className="mt-4 max-w-[380px]">{button}</View>
              </View>
              <View className="min-w-0 flex-1">{rest}</View>
            </View>
          ) : (
            <View>{todayPart}{rest}</View>
          )}
        </View>
      </ScrollView>
      {wide ? null : <View style={{ paddingTop: 8, paddingBottom: 8 + barInset }}>{button}</View>}
    </Screen>
  )
}
