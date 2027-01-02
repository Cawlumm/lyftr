import { useEffect, useState } from 'react'
import { Image, Platform, Pressable, ScrollView, View } from 'react-native'
import { router, type Href } from 'expo-router'
import {
  activeSessionExercisesForDay, applyProgramOp, dayLabel, dayOffer, formatDay, freshDay, isDayStartable,
  isLinkedToNext, linkWithNext, moveItem, normaliseSupersets, plannedLifts, programRequest, setInputs, shortExerciseName,
  trackingTypeOf, uiMessage, unlinkFromNext, useAsyncAction, useTranslation, uuidV4, weightShort,
  type Program,
  type EditDay, type EditRow, type Exercise, type ProgramDay, type ProgramOp, type SetsDelta,
} from '@lyftr/shared'
import {
  ActionSheet, Alert, AppText, Button, ConfirmSheet, ErrorState, IconButton, PageHeader, Screen, SkeletonList, Toast, deleteConfirmProps,
  interactive, linkProps,
} from '../ui'
import { edgeBleed } from '../ui/ContentColumn'
import {
  ArrowUpDown, BookOpen, Check, Copy, Dumbbell, Edit2, FileText, Moon, MoreHorizontal, Play, Plus, Trash2,
} from '../ui/icons'
import { TextSheet } from '../ui/TextSheet'
import { useTabBarInset } from '../shell/barLayout'
import { EditBanners } from '../train/EditNotices'
import { LiftThing } from '../train/LiftThing'
import { ART } from '../progress/liftArt'
import { TextLink } from '../train/TextLink'
import { useOffer } from '../train/useOffer'
import { liftFigures } from '../train/words'
import { ExercisePicker } from '../workouts/ExercisePicker'
import { ReorderExercisesSheet } from '../workouts/ReorderExercisesSheet'
import { SupersetList } from '../workouts/SupersetReadOnly'
import { client, lastTimesNow, useBests, useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { keepCurrent, makeCurrent } from '../../lib/currentProgram'
import { useCurrentProgram } from '../../lib/useCurrentProgram'
import { startProgramDay } from '../../lib/startProgramDay'
import { startDay } from '../../lib/daySize'
import { haptic } from '../../lib/haptics'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { useDisplayUnit } from '../../lib/useUnitKnown'
import { useTheme } from '../../theme/useTheme'
import { DayFromSheet } from './DayFromSheet'
import { ExerciseSheet } from './ExerciseSheet'
import { useSuggestionsLeft } from '../../shop/free'
import { SuggestSheet } from './SuggestSheet'
import { useDraftOrder } from '../../hooks/useDraftOrder'
import { useProgramEdits } from './useProgramEdits'
import { useRounds } from './useRounds'
import { Wall } from './Wall'
import { useRoutineGate } from '../../shop/useRoutineGate'
import { fit } from '../../shop/fit'

// Fixed for the life of the app, so the hooks keep their order.
const useProgramWeek = fit ? fit.useProgramWeek : () => null

/** How long Undo stands. */
export const UNDO_MS = 6000
// Start and the air round it. Undo stands above it: in its place, a late tap would start the workout.
const START_BUTTON = 72
const PLATE = require('../../../assets/lift/load-2.5.webp')
// The plate of a best.

type Menu = 'program' | 'day' | 'addDay'
type Text = 'name' | 'notes' | 'dayName' | { note: string }

/** One program and everything that changes it, each change saved by itself. */
export function ProgramPage({ id }: { id: number }) {
  const { t } = useTranslation()
  const edits = useProgramEdits(id)
  const rounds = useRounds(id)
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const settings = useSettingsStore((s) => s.settings)
  const restOn = settings.rest_enabled ?? true
  const unit = useDisplayUnit()
  const wUnit = weightShort(unit)
  const bests = useBests((s) => s.bests)
  const syncBests = useBests((s) => s.sync)
  const running = useWorkoutSession((s) => s.session !== null)
  const barInset = useTabBarInset()
  const { lg } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg
  const { colors, accent } = useTheme()
  const gate = useRoutineGate()
  const current = useCurrentProgram()
  const thisWeek = useProgramWeek(edits.doc as Program | null)

  const [picked, setPicked] = useState<string | null>(null)
  // While a week is changed the page shows that; the plan itself is one tap away, to edit it.
  const [ownPlan, setOwnPlan] = useState(false)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [text, setText] = useState<Text | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [swapping, setSwapping] = useState<string | null>(null)
  const [ordering, setOrdering] = useState<'rows' | 'days' | null>(null)
  const [fromOther, setFromOther] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => { void fetchSettings(); void syncBests() }, [fetchSettings, syncBests])

  const shown = edits.doc?.days
  const orderDayList = shown?.find((d) => d.key === picked) ?? shown?.[(thisWeek ? thisWeek.mark(edits.doc!) : edits.doc!).current_day_index] ?? shown?.[0]
  const rowOrder = useDraftOrder<EditRow>(orderDayList?.exercises ?? [], (next) => orderDayList && edits.change({ t: 'order', day: orderDayList.key, rows: next.map((r) => ({ key: r.key, group: r.superset_group ?? null })) }))
  const dayOrder = useDraftOrder<EditDay>(shown ?? [], (next) => edits.change({ t: 'dayOrder', days: next.map((d) => d.key) }))

  const tipsLeft = useSuggestionsLeft()
  const offer = useOffer(() => {}, (taken) => {
    const doc = edits.doc
    if (doc) edits.change({ t: 'resolve', accept: keysOfSets(doc.days, taken.setIds), dismiss: [] }, false)
  })

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/programs'))

  const remove = useAsyncAction(async () => {
    // What is on its way goes first; what waits for signal goes with the program.
    await edits.settled()
    await client.programAPI.delete(id)
    edits.forget()
    goBack()
  }, t('programs.deleteFailed'))

  const copy = useAsyncAction(async () => {
    if (!edits.doc) return
    await edits.settled()
    await keepCurrent(client)
    const made = await client.programAPI.create(programRequest({ ...edits.doc, name: t('programs.page.copyName', { name: edits.doc.name }) }))
    router.replace(`/programs/${made.id}` as Href)
  }, t('programs.page.copyFailed'))

  if (edits.loading) {
    return (
      <Screen maxWidth={wide ? 'wide' : 'medium'}>
        <PageHeader back={{ onPress: goBack, label: t('common.back') }} />
        <View accessible accessibilityRole="progressbar" accessibilityLabel={t('common.loading')}><SkeletonList lines={2} /></View>
      </Screen>
    )
  }
  if (!edits.doc) {
    return (
      <Screen maxWidth="medium">
        <View className="flex-1 py-4">
          <ErrorState
            size="page"
            title={t('programs.detail.loadFailed')}
            message={edits.error ? uiMessage(edits.error) : t('programs.detail.gone')}
            onRetry={edits.reload}
            secondary={<Button title={t('programs.detail.backToPrograms')} variant="secondary" onPress={goBack} />}
          />
        </View>
      </Screen>
    )
  }

  const doc = edits.doc
  const planned = offer.taken ? applyProgramOp(doc, { t: 'resolve', accept: keysOfSets(doc.days, offer.taken.setIds), dismiss: [] }) : doc
  // Days a changed workout covered read as done; the plan itself is not touched.
  const program = thisWeek ? thisWeek.mark(planned) : planned
  const days = program.days
  const day: EditDay | undefined = days.find((d) => d.key === picked) ?? days[program.current_day_index] ?? days[0]
  const at = day ? days.indexOf(day) : 0
  const name = day ? dayLabel(day, at) : ''
  const rows = day?.exercises ?? []
  const lifts = day ? plannedLifts(activeSessionExercisesForDay(day as ProgramDay)) : []

  // A change made while the new weights wait sends them first, so both are of one program.
  const change = (op: ProgramOp) => { offer.flush(); edits.change(op) }
  const openRow = (key: string) => { if (!edits.busy) { offer.flush(); setOpen(key) } }

  const showMenu = (next: Menu) => () => setMenu(next)
  const programMenu = showMenu('program')
  const dayMenu = showMenu('day')
  const addDayMenu = showMenu('addDay')
  const write = (next: Text) => () => setText(next)
  const editName = write('name')
  const editNotes = write('notes')
  const editDayName = write('dayName')
  const orderDays = () => setOrdering('days')
  const orderExercises = () => { offer.flush(); setOrdering('rows') }
  const setRest = (rest: boolean) => () => day && change({ t: 'day', day: day.key, patch: { is_rest_day: rest } })
  const removeDay = () => day && change({ t: 'removeDay', day: day.key })
  const rename = (patch: { name?: string; notes?: string }) => change({ t: 'info', patch })
  const renameDay = (next: string) => { if (next && day) change({ t: 'day', day: day.key, patch: { name: next } }) }
  const changeRow = (row: string, patch: Extract<ProgramOp, { t: 'row' }>['patch'], sets?: SetsDelta) => day && change({ t: 'row', day: day.key, row, patch, ...(sets ? { sets } : {}) })
  const removeRow = (row: string) => day && change({ t: 'removeRows', day: day.key, rows: [row] })
  const moveDay = (from: number, to: number) => dayOrder.move((list) => moveItem(list, from, to))
  const moveRow = (from: number, to: number) => rowOrder.move((list) => normaliseSupersets(moveItem(list, from, to)))
  const addRows = (exercises: Exercise[]) => { setAdding(false); if (day) change({ t: 'addRows', day: day.key, rows: exercises.map(newRow) }) }
  const orderRows = (next: EditRow[]) => day && change({ t: 'order', day: day.key, rows: next.map((r) => ({ key: r.key, group: r.superset_group ?? null })) })
  const addDay = (rest: boolean, from?: ProgramDay | EditDay) => {
    const made = freshDay(from ?? { is_rest_day: rest }, days.length)
    // A copy is the server's to make, of the day as it holds it.
    change({ t: 'addDay', day: made, at: days.length, ...(from?.id != null ? { copyOf: from.id } : {}) })
    setPicked(made.key)
  }
  const newRow = (exercise: Exercise): EditRow => {
    const key = uuidV4()
    const counted = setInputs(trackingTypeOf(exercise)).reps
    const last = lastTimesNow()[exercise.id]?.sets
    const sets = last?.length ? last : Array.from({ length: 3 }, () => ({ reps: counted ? 10 : 0, weight: 0, duration: 0, distance: 0 }))
    return {
      key, client_id: key, exercise_id: exercise.id, exercise, notes: '', rest_seconds: settings.rest_seconds_default ?? 90, superset_group: null,
      sets: sets.map((s, i) => ({ key: uuidV4(), set_number: i + 1, target_reps: s.reps, target_weight: s.weight, target_duration: s.duration ?? 0, target_distance: s.distance ?? 0 })),
    }
  }
  const swap = (exercise: Exercise) => {
    const row = rows.find((r) => r.key === swapping)
    setSwapping(null)
    if (!day || !row) return
    const sameType = trackingTypeOf(row.exercise) === trackingTypeOf(exercise)
    change({ t: 'row', day: day.key, row: row.key, patch: { exercise_id: exercise.id, exercise, ...(sameType ? {} : { sets: newRow(exercise).sets }) } })
  }

  const opened = rows.find((r) => r.key === open) ?? null
  const supersetOf = (row: EditRow) => {
    const i = rows.indexOf(row)
    if (rows.length < 2 || i < 0) return undefined
    const linked = isLinkedToNext(rows, i) ? i : i > 0 && isLinkedToNext(rows, i - 1) ? i - 1 : -1
    if (linked >= 0) return { label: t('programs.page.unlink'), press: () => { orderRows(unlinkFromNext(rows, linked)); setOpen(null) } }
    const to = i < rows.length - 1 ? i : i - 1
    const other = rows[to === i ? i + 1 : to]
    return { label: t('programs.page.superset', { name: shortExerciseName(other.exercise?.name ?? '') }), press: () => { orderRows(linkWithNext(rows, to)); setOpen(null) } }
  }

  const waiting = days.flatMap((d) => dayOffer(d as ProgramDay)?.setIds ?? [])
  const waitingLifts = days.reduce((n, d) => n + (dayOffer(d as ProgramDay)?.lifts ?? 0), 0)

  const waitingBest = days.some((d) => d.exercises.some((r) => r.sets.some((s) => s.suggested_reps != null && s.suggested_is_pr)))

  const workouts = rounds?.rounds.reduce((n, r) => n + r.workouts.length, 0) ?? 0
  const since = rounds && !rounds.more && workouts > 0 ? rounds.rounds[rounds.rounds.length - 1] : null
  const subtitle = since
    ? t('programs.page.since', { round: rounds!.rounds.length, workouts: t('programs.page.workouts', { count: workouts }), date: formatDay(since.began, 'monthDayLong') })
    : days.length ? t('programs.page.daysThen', { count: days.length, done: program.done_day_ids?.length ?? 0 }) : ''

  // Another program is what Home and Train go by. One with nothing to do cannot take its place.
  const notCurrent = !!current && current.id !== id && isDayStartable(days[program.current_day_index] as ProgramDay | undefined)
  const makeIt = () => { haptic.commit(); void makeCurrent({ id }) }

  const startable = isDayStartable(day as ProgramDay | undefined)
  const start = () => {
    if (running) { router.navigate('/workouts/active'); return }
    if (!day || !startable) return
    haptic.commit()
    offer.flush()
    startProgramDay(program, day as ProgramDay)
    router.navigate('/workouts/active')
  }
  // While this week is changed, Start starts the changed workout that covers the day shown.
  const changedDay = thisWeek?.day(day as ProgramDay | undefined) ?? null
  const changedStart = running ? undefined : changedDay && ownPlan ? null : thisWeek?.start(day as ProgramDay | undefined)
  const button = changedStart !== null && (running || startable || changedStart) ? (
    <Button
      size="pill" className="min-h-[56px]"
      icon={running ? undefined : Play}
      title={running ? t('train.back') : changedStart?.title ?? startDay(t, name)}
      onPress={changedStart?.onPress ?? start}
    />
  ) : null

  const soft = (label: string, icon: typeof Plus, onPress: () => void) => {
    const Glyph = icon
    return (
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        className={`min-h-12 flex-row items-center gap-2 active:opacity-60 ${interactive('hover:opacity-80', { inset: true })}`}
      >
        <Glyph size={18} color={accent} />
        <AppText variant="bodySemibold" style={{ color: accent }}>{label}</AppText>
      </Pressable>
    )
  }

  const liftRow = (row: EditRow, i: number) => {
    const lift = lifts[i]
    const [amount, weight] = liftFigures(lift, wUnit, t as never)
    const full = row.exercise?.name ?? t('workouts.form.exerciseFallback')
    const href = `/programs/exercise/${row.exercise_id}`
    return (
      <View key={row.key} className="min-h-[64px] flex-row items-center gap-3 py-1">
        <Pressable
          {...linkProps(href, () => router.push(href as Href))}
          accessibilityLabel={t('programs.page.howName', { name: full })}
          className={`justify-center active:opacity-70 ${interactive('hover:opacity-85', { inset: true })}`}
        >
          <LiftThing
            start
            exercise={row.exercise}
            picture={lift.picture} lbs={lift.weight} unit={unit} settings={settings}
            heaviest={bests?.find((b) => b.exercise_id === row.exercise_id)?.heaviest ?? 0}
          />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[t('programs.page.edit', { name: full }), amount, weight, row.notes].filter(Boolean).join(', ')}
          onPress={() => openRow(row.key)}
          className={`min-h-[64px] min-w-0 flex-1 justify-center active:opacity-70 ${interactive('hover:opacity-85', { inset: true })}`}
        >
          <AppText variant="subheading" className="text-[16.5px] leading-[20px]">{shortExerciseName(full)}</AppText>
          <AppText variant="bodySemibold" color="secondary" className="text-[15px]">{weight ? `${amount} · ${weight}` : amount}</AppText>
          {row.notes ? <AppText variant="caption" numberOfLines={2}>{row.notes}</AppText> : null}
        </Pressable>
      </View>
    )
  }

  const head = (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('programs.page.renameLabel', { name: program.name })}
        onPress={editName}
        className={`min-h-11 justify-center active:opacity-60 ${interactive('hover:opacity-85', { inset: true })}`}
      >
        <AppText variant="display" headingLevel={1} className="font-display text-[30px] leading-[36px]">{program.name}</AppText>
      </Pressable>
      {subtitle ? <AppText variant="body" color="secondary">{subtitle}</AppText> : null}
      {notCurrent ? (
        <View className="flex-row flex-wrap items-center gap-x-1">
          <AppText variant="body" color="secondary">{t('programs.current.other', { name: current.name })}</AppText>
          <View className="-ml-2"><TextLink title={t('programs.current.make')} onPress={makeIt} /></View>
        </View>
      ) : null}
      {program.notes ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('programs.page.descriptionLabel', { text: program.notes })}
          onPress={editNotes}
          className={`min-h-11 justify-center active:opacity-60 ${interactive('hover:opacity-85', { inset: true })}`}
        >
          <AppText variant="body" color="secondary">{program.notes}</AppText>
        </Pressable>
      ) : null}
      {days.length ? (
        <Wall program={program} rounds={rounds?.rounds ?? []} picked={day?.key} onPick={(key) => { haptic.select(); setPicked(key) }} />
      ) : null}
      {(waiting.length && tipsLeft !== 0) || offer.taken ? (
        <View className="mt-3 min-h-[56px] flex-row items-center gap-3 rounded-full bg-surface-muted py-1 pl-4 pr-5">
          {waitingBest ? (
            <Image source={ART.discBest} accessible accessibilityLabel={t('programs.page.best')} alt={t('programs.page.best')} style={{ width: 32, height: 32 }} />
          ) : <Image source={PLATE} accessible={false} aria-hidden style={{ width: 32, height: 44 }} resizeMode="contain" />}
          {offer.taken ? (
            <AppText variant="bodySemibold" className="min-w-0 flex-1" accessibilityLiveRegion="polite">{t('programs.page.used')}</AppText>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityHint={t('programs.page.seeEach')}
              onPress={() => setSuggesting(true)}
              className={`min-h-11 min-w-0 flex-1 justify-center active:opacity-60 ${interactive('hover:opacity-80', { inset: true })}`}
            >
              <AppText variant="bodySemibold">{t('programs.page.ready', { count: waitingLifts })}</AppText>
              <AppText variant="caption">{tipsLeft === null ? t('programs.page.seeEach') : t('pro.free.tips', { count: tipsLeft })}</AppText>
            </Pressable>
          )}
          <TextLink
            title={offer.taken ? t('common.undo') : t('programs.page.use')}
            onPress={offer.taken ? offer.undo : () => { haptic.commit(); offer.put({ programId: id, dayId: 0, setIds: waiting, lifts: waitingLifts }) }}
          />
        </View>
      ) : null}
      {thisWeek?.card}
      {wide && button ? <View className="mt-5 max-w-[380px]">{button}</View> : null}
    </View>
  )

  const after = days.slice(at + 1).concat(days).find((d) => !d.is_rest_day)
  const lower = !day ? (
    <View className="mt-4 gap-2">
      <AppText variant="body" color="secondary">{t('programs.page.noDays')}</AppText>
      {soft(t('programs.page.addDay'), Plus, addDayMenu)}
    </View>
  ) : changedDay && !ownPlan ? (
    <View className="mt-4">
      <AppText variant="heading" headingLevel={2} className="text-[23px] leading-[28px]">{changedDay.name}</AppText>
      {changedDay.content}
      <View className="-ml-2 mt-1 flex-row"><TextLink title={t('fit.editPlan')} onPress={() => setOwnPlan(true)} /></View>
    </View>
  ) : (
    <View className="mt-4">
      {changedDay ? (
        <View className="mb-2">
          <AppText variant="body" color="secondary">{t('fit.ownPlan')}</AppText>
          <View className="-ml-2 flex-row"><TextLink title={t('fit.backToWeek')} onPress={() => setOwnPlan(false)} /></View>
        </View>
      ) : null}
      <View className="flex-row items-center justify-between gap-3">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('programs.page.dayOptions', { name })}
          onPress={dayMenu}
          className={`min-h-11 min-w-0 flex-1 flex-row items-center gap-1 active:opacity-60 ${interactive('hover:opacity-80', { inset: true })}`}
        >
          <AppText variant="heading" headingLevel={2} className="shrink text-[23px] leading-[28px]">{name}</AppText>
          <MoreHorizontal size={17} color={colors.txMuted} />
        </Pressable>
        {rows.length > 1 ? <TextLink title={t('workouts.reorder.button')} label={t('workouts.reorder.title')} onPress={orderExercises} /> : null}
      </View>
      {day.is_rest_day ? (
        <View>
          <AppText variant="body" color="secondary">
            {after ? t('programs.page.free', { name: dayLabel(after, days.indexOf(after)) }) : t('programs.page.freeOnly')}
          </AppText>
          <View className="flex-row flex-wrap items-center gap-x-5">
            {soft(t('programs.page.makeWorkout'), Dumbbell, setRest(false))}
            <TextLink title={t('programs.page.takeOut')} onPress={removeDay} />
          </View>
        </View>
      ) : (
        <View>
          <SupersetList rows={rows} restOn={restOn} renderMember={(row, slot) => <View key={row.key} className={slot.grouped ? 'px-2' : ''}>{liftRow(row, slot.index)}</View>} />
          {soft(t('programs.page.addExercise'), Plus, () => { offer.flush(); setAdding(true) })}
        </View>
      )}
    </View>
  )

  const message = remove.error || copy.error

  return (
    <Screen maxWidth={wide ? 'wide' : 'medium'}>
      <PageHeader
        back={{ onPress: goBack, label: t('common.back') }}
        action={<IconButton icon={MoreHorizontal} label={t('programs.page.more')} onPress={programMenu} variant="ghost" size="md" disabled={edits.busy} />}
      />
      <ScrollView
        style={edgeBleed.style}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: edgeBleed.pad, paddingBottom: wide || !button ? 32 + barInset : 24 }}
      >
        <EditBanners edits={edits} waiting={t('programs.page.waiting')} />
        {message && !confirming ? <Alert variant="error" size="compact" className="mb-3">{message}</Alert> : null}
        <View aria-busy={edits.busy} style={edits.busy ? { opacity: edits.dimmed ? 0.5 : 1, pointerEvents: 'none' } : undefined}>
          {wide ? (
            <View className="flex-row items-start gap-14">
              <View className="min-w-0 flex-1">{head}</View>
              <View className="min-w-0 flex-1">{lower}</View>
            </View>
          ) : (
            <View>{head}{lower}</View>
          )}
        </View>
      </ScrollView>
      {!wide && button ? <View style={{ paddingTop: 8, paddingBottom: 8 + barInset }}>{button}</View> : null}

      {edits.undo ? (
        <Toast
          key={edits.undo.id}
          title={t(`programs.page.undo.${edits.undo.change.t}`)}
          action={{ label: t('common.undo'), onPress: edits.takeBack }}
          onDismiss={edits.closeUndo}
          autoDismissMs={UNDO_MS}
          above={!wide && button ? START_BUTTON : 0}
        />
      ) : null}

      <ActionSheet
        open={menu === 'program'}
        onClose={() => setMenu(null)}
        title={program.name}
        actions={[
          { label: t('programs.page.rename'), icon: Edit2, onPress: editName },
          { label: t('programs.page.description'), icon: FileText, onPress: editNotes },
          ...(days.length > 1 ? [{ label: t('programs.page.dayOrder'), icon: ArrowUpDown, onPress: orderDays }] : []),
          { label: t('programs.page.addDay'), icon: Plus, onPress: addDayMenu },
          ...(notCurrent ? [{ label: t('programs.current.make'), icon: Check, onPress: makeIt }] : []),
          { label: t('programs.page.copy'), icon: Copy, onPress: () => gate(() => { void copy.run() }) },
          { label: t('programs.page.delete'), icon: Trash2, destructive: true, onPress: () => setConfirming(true) },
        ]}
      />
      <ActionSheet
        open={menu === 'day'}
        onClose={() => setMenu(null)}
        title={name}
        actions={day ? [
          { label: t('programs.page.rename'), icon: Edit2, onPress: editDayName },
          ...(day.is_rest_day
            ? [{ label: t('programs.page.makeWorkout'), icon: Dumbbell, onPress: setRest(false) }]
            : [{ label: t('programs.page.makeRest'), icon: Moon, onPress: setRest(true) }]),
          ...[{ label: t('programs.page.copyDay'), icon: Copy, onPress: () => addDay(false, day) }],
          { label: t('programs.page.removeDay'), icon: Trash2, destructive: true, onPress: removeDay },
        ] : []}
      />
      <ActionSheet
        open={menu === 'addDay'}
        onClose={() => setMenu(null)}
        title={t('programs.page.addDay')}
        actions={[
          { label: t('programs.page.workoutDay'), icon: Dumbbell, onPress: () => addDay(false) },
          { label: t('programs.page.restDay'), icon: Moon, onPress: () => addDay(true) },
          ...(day && !day.is_rest_day ? [{ label: t('programs.page.copyOf', { name }), icon: Copy, onPress: () => addDay(false, day) }] : []),
          { label: t('programs.page.fromOther'), icon: BookOpen, onPress: () => setFromOther(true) },
        ]}
      />
      <DayFromSheet open={fromOther} program={id} onClose={() => setFromOther(false)} onPick={(from) => addDay(false, from)} />

      <ExerciseSheet
        row={opened}
        onClose={() => setOpen(null)}
        onChange={(patch, sets) => opened && changeRow(opened.key, patch, sets)}
        onRemove={() => opened && removeRow(opened.key)}
        onSwap={() => { setSwapping(open); setOpen(null) }}
        onNote={() => { setText({ note: open! }); setOpen(null) }}
        superset={opened ? supersetOf(opened) : undefined}
      />
      <SuggestSheet open={suggesting} program={doc} unit={unit} onClose={() => setSuggesting(false)} onChange={change} />

      {text === 'name' ? (
        <TextSheet open title={t('programs.page.name')} value={program.name} required={t('programs.page.nameRequired')} onSave={(next) => rename({ name: next })} onClose={() => setText(null)} />
      ) : text === 'notes' ? (
        <TextSheet open multiline title={t('programs.page.description')} value={program.notes ?? ''} onSave={(next) => rename({ notes: next })} onClose={() => setText(null)} />
      ) : text === 'dayName' && day ? (
        <TextSheet open title={t('programs.page.dayName')} value={day.name ?? ''} required={day.name ? t('programs.page.nameRequired') : undefined} onSave={renameDay} onClose={() => setText(null)} />
      ) : text && typeof text === 'object' && day ? (
        <TextSheet
          open multiline title={t('common.notes')}
          sub={shortExerciseName(rows.find((r) => r.key === text.note)?.exercise?.name ?? '')}
          value={rows.find((r) => r.key === text.note)?.notes ?? ''}
          onSave={(next) => changeRow(text.note, { notes: next })}
          onClose={() => setText(null)}
        />
      ) : null}

      <ReorderExercisesSheet
        open={ordering === 'rows'}
        names={rowOrder.items.map((r) => r.exercise?.name ?? t('workouts.form.exerciseFallback'))}
        rowKeys={rowOrder.items.map((r) => r.key)}
        groups={rowOrder.items.map((r) => r.superset_group)}
        onMove={moveRow}
        onClose={() => { rowOrder.close(); setOrdering(null) }}
      />
      <ReorderExercisesSheet
        open={ordering === 'days'}
        title={t('programs.page.dayOrder')}
        names={dayOrder.items.map((d, i) => dayLabel(d, i))}
        rowKeys={dayOrder.items.map((d) => d.key)}
        onMove={moveDay}
        onClose={() => { dayOrder.close(); setOrdering(null) }}
      />
      {adding && day ? (
        <ExercisePicker
          title={t('programs.page.addTo', { day: name })}
          place={day.key}
          selectedIds={rows.map((r) => r.exercise_id)}
          onSelect={(exercise) => addRows([exercise])}
          onSelectMany={addRows}
          onClose={() => setAdding(false)}
        />
      ) : null}
      {swapping ? <ExercisePicker place={swapping} selectedIds={rows.map((r) => r.exercise_id)} onSelect={swap} onClose={() => setSwapping(null)} /> : null}

      <ConfirmSheet
        {...deleteConfirmProps({ title: t('programs.deleteConfirmTitle'), name: program.name })}
        open={confirming}
        busy={remove.busy}
        error={remove.error}
        onConfirm={() => { void remove.run() }}
        onCancel={() => { setConfirming(false); remove.reset() }}
      />
    </Screen>
  )
}

const keysOfSets = (days: EditDay[], ids: number[]): string[] => {
  const wanted = new Set(ids)
  return days.flatMap((d) => d.exercises).flatMap((r) => r.sets).filter((s) => s.id != null && wanted.has(s.id)).map((s) => s.key)
}
