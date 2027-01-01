import { useState } from 'react'
import { Image, Platform, Pressable, ScrollView, View } from 'react-native'
import { router } from 'expo-router'
import {
  acceptOffer, activeSessionExercisesForDay, dayLabel, dayOffer, isDayStartable, nextPlannedDay, plannedLifts, sessionTitle, todayStr, todaysDay, useTranslation, weightShort,
  workoutDay, type Program, type ProgramDay,
} from '@lyftr/shared'
import { AppText, Button, EmptyState, ErrorState, IconButton, interactive, linkProps, Screen, SearchField } from '../ui'
import { edgeBleed } from '../ui/ContentColumn'
import { BookOpen, ChevronDown, Play, Plus } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'
import { FreeRoutines } from '../pro/FreeCount'
import { ProgramCard } from '../programs/ProgramCard'
import { ProgramsSkeleton } from '../programs/ProgramsSkeleton'
import { TrainHeader } from '../shell/TabHeader'
import { useTabBarInset } from '../shell/barLayout'
import { homeDay } from '../dashboard/week'
import { lastTimesNow, useLastSets, useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { usePendingUploads, pendingAsWorkout } from '../../lib/pendingUploads'
import { makeCurrent } from '../../lib/currentProgram'
import { usePickedDay } from '../../lib/pickedDay'
import { startEmptyWorkout, startProgramDay } from '../../lib/startProgramDay'
import { sessionFor, useWeekPrograms } from '../../shop/fit'
import { goals } from '../../shop/goals'
import { haptic } from '../../lib/haptics'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { useDisplayUnit } from '../../lib/useUnitKnown'
import { EditNotices } from './EditNotices'
import { LiftRow } from './LiftRow'
import { TextLink } from './TextLink'
import { useSuggestionsLeft } from '../../shop/free'
import { useOffer } from './useOffer'
import { weightText } from './words'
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
  const unit = useDisplayUnit()
  const wUnit = weightShort(unit)
  const settings = useSettingsStore((s) => s.settings)
  const sessionName = useWorkoutSession((s) => (s.session ? sessionTitle(s.session) : null))
  // Read so that "last time" arriving redraws what Start would fill in.
  useLastSets((s) => s.last)
  const pending = usePendingUploads()
  const { programs, recent, replace, reload, error } = usePlan()
  const today = todayStr()
  const trained = [...(recent ?? []).map((r) => r.day), ...pending.map((e) => workoutDay(pendingAsWorkout(e)))]
  const { picked: chosen } = usePickedDay(trained, today)
  const offer = useOffer(replace)
  const tipsLeft = useSuggestionsLeft()
  const [search, setSearch] = useState('')
  const [picking, setPicking] = useState(false)
  const { programs: thisWeek, perWeek } = useWeekPrograms(programs ?? [])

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
  const next = nextPlannedDay(thisWeek, queued)
  const program = next?.program
  const day: ProgramDay | undefined = next?.day
  const taken = offer.taken && offer.taken.dayId === day?.id ? offer.taken : null
  const shownDay = day && taken ? acceptOffer(day, taken.setIds) : day
  const fill = (d: ProgramDay) => sessionFor(d, activeSessionExercisesForDay(d), lastTimesNow())
  const lifts = shownDay ? plannedLifts(fill(shownDay), taken ? plannedLifts(fill(day!)) : undefined) : []
  // A changed day is this week's own: the plan's new weights are not put on it.
  const waiting = day && !('covers' in day) ? dayOffer(day) : null

  const state = homeDay({ trained, daysPerWeek: perWeek(settings.days_per_week), today, picked: chosen })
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

  const offerLine = waiting && program && day?.id != null && (taken || tipsLeft !== 0) ? (
    <View className="mt-3 min-h-[56px] flex-row items-center gap-3 rounded-full bg-surface-muted py-1 pl-4 pr-5">
      <Image source={PLATE} accessible={false} aria-hidden style={{ width: 32, height: 44 }} resizeMode="contain" />
      <View className="min-w-0 flex-1">
      <AppText variant="bodySemibold" accessibilityLiveRegion="polite">
        {taken ? t('train.putDone')
          : waiting.more !== null && wUnit ? t('train.ready', { count: waiting.lifts, more: weightText(waiting.more, wUnit) })
            : t('train.readyMore', { count: waiting.lifts })}
      </AppText>
      {tipsLeft !== null && !taken ? <AppText variant="caption">{t('pro.free.tips', { count: tipsLeft })}</AppText> : null}
      </View>
      {taken?.sent ? null : (
        <TextLink
          title={t(taken ? 'train.undo' : 'train.putOn')}
          onPress={taken ? offer.undo : () => { haptic.commit(); offer.put({ programId: program.id, dayId: day.id!, setIds: waiting.setIds, lifts: waiting.lifts }) }}
        />
      )}
    </View>
  ) : null

  const workoutDays = (program?.days ?? []).filter((d) => !d.is_rest_day)
  const at = day ? workoutDays.findIndex((d) => d.id === day.id) + 1 : 0
  const others = programs.filter((p) => p.id !== program?.id)
  const weekOf = new Map(thisWeek.map((p) => [p.id, p]))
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
      <View className={off && sessionName === null ? 'mt-3' : 'mt-1'}>{lifts.map((l, i) => <LiftRow key={`${l.exerciseId}:${i}`} lift={l} href={`/workouts/exercise/${l.exerciseId}`} />)}</View>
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

  // Under the list of routines, where a new one is thought of. Not while a search leaves some of them out.
  const free = search.trim() ? null : <FreeRoutines routines={programs} onceBegun className="mt-5" />
  const rest = others.length ? (
    <View className="mt-6 gap-1">
      {program ? <AppText variant="heading">{t('train.other')}</AppText> : null}
      {programs.length >= SEARCH_FROM ? <SearchField value={search} onChangeText={setSearch} placeholder={t('programs.list.searchPlaceholder')} /> : null}
      {found.map((p: Program) => <ProgramCard key={p.id} program={p} week={weekOf.get(p.id)} onPress={() => router.push(`/programs/${p.id}`)} onDeleted={() => { void reload() }} onMakeCurrent={program && isDayStartable(todaysDay(p)) ? () => { haptic.commit(); void makeCurrent(p).then(reload) } : undefined} />)}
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
          {goals ? <goals.TrainCard /> : null}
          <EditNotices />
          {wide ? (
            <View className="flex-row items-start gap-14">
              <View className="min-w-0 flex-1">
                {todayPart}
                <View className="mt-4 max-w-[380px]">{button}</View>
              </View>
              <View className="min-w-0 flex-1">{rest}{free}</View>
            </View>
          ) : (
            <View>{todayPart}{rest}{free}</View>
          )}
        </View>
      </ScrollView>
      {wide ? null : <View style={{ paddingTop: 8, paddingBottom: 8 + barInset }}>{button}</View>}
    </Screen>
  )
}
