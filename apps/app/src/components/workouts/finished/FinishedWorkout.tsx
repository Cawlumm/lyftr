import { useEffect, useState } from 'react'
import { Platform, Pressable, ScrollView, View } from 'react-native'
import { router, type Href } from 'expo-router'
import { shortExerciseName, workoutTitle,
  apiErrorMessage, calcVolume, countWorkingSets, displayVolume, exerciseRows, fmtClock, formatDay, formatDistance, formatNumber,
  isLinkedToNext, linkWithNext, moveItem, normaliseSupersets, unlinkFromNext, 
  rowOfWorkout, sessionFromWorkout, trackingTypeOf, uiMessage, useAsyncAction, useTranslation, uuidV4, weightShort,
  workoutDay, workoutDistance, type EditExercise, type Exercise, type SetPatch, type WorkoutChange,
} from '@lyftr/shared'
import {
  Alert, AppText, Button, ConfirmSheet, ErrorState, IconButton, Icon, Loading, Menu, Screen, Toast, deleteConfirmProps,
  interactive, linkProps,
} from '../../ui'
import { edgeBleed } from '../../ui/ContentColumn'
import { ArrowLeft, BookOpen, CalendarDays, ChevronRight, Edit2, FileText, ArrowUpDown, Clock, Link2, MoreVertical, Plus, Unlink2, Repeat, Share, Trash2 } from '../../ui/icons'
import { useTabBarInset } from '../../shell/barLayout'
import { TextLink } from '../../train/TextLink'
import { ExercisePicker } from '../ExercisePicker'
import { ReorderExercisesSheet } from '../ReorderExercisesSheet'
import { SupersetList } from '../SupersetReadOnly'
import { client, useServerInfo, useSettingsStore, useWorkoutSession } from '../../../lib/lyftr'
import { useBreakpoint } from '../../../lib/useBreakpoint'
import { useDisplayUnit } from '../../../lib/useUnitKnown'
import { useTheme } from '../../../theme/useTheme'
import { DetailSheet, type Detail } from './DetailSheets'
import { LoadedBar } from './LoadedBar'
import { ProgramDaySheet, type AddedDay } from './ProgramDaySheet'
import { SetDisc } from './SetDisc'
import { SetSheet, type SetTarget } from './SetSheet'
import { ShareWorkout } from './ShareWorkout'
import { useWorkoutEdits } from './useWorkoutEdits'

/** How long Undo stands. */
// The box of a menu's button, 44 square.
const MENU_BOX = 'h-11 w-11 items-center justify-center rounded-full active:opacity-60'

export const UNDO_MS = 6000

const UNDO_TITLE = {
  info: 'workouts.page.changed', set: 'workouts.page.setChanged', addSet: 'workouts.page.setAdded', removeSet: 'workouts.page.setRemoved',
  addExercise: 'workouts.page.exerciseAdded', removeExercise: 'workouts.page.exerciseRemoved', rows: 'workouts.page.changed', exercise: 'workouts.page.changed',
} as const satisfies Record<WorkoutChange['t'], string>

// Working sets and warm-ups are counted apart, as they are named in a workout.
const places = (ex: EditExercise) => {
  let working = 0
  let warm = 0
  return ex.sets.map((set) => ({ set, number: set.is_warmup ? ++warm : ++working }))
}

/** One finished workout, changed where it is read. */
export function FinishedWorkout({ id }: { id: number }) {
  const { t } = useTranslation()
  const edits = useWorkoutEdits(id)
  const { workout } = edits
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const restOn = useSettingsStore((s) => s.settings.rest_enabled ?? true)
  const restDefault = useSettingsStore((s) => s.settings.rest_seconds_default ?? 90)
  const unit = weightShort(useDisplayUnit())
  const info = useServerInfo()
  const running = useWorkoutSession((s) => s.session !== null)
  const barInset = useTabBarInset()
  const { lg } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg
  const { colors, accent } = useTheme()

  const [detail, setDetail] = useState<Detail | null>(null)
  const [open, setOpen] = useState<{ ex: string; set: string } | null>(null)
  const [picking, setPicking] = useState(false)
  const [ordering, setOrdering] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [making, setMaking] = useState(false)
  const [made, setMade] = useState<AddedDay | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [onlyOne, setOnlyOne] = useState(false)

  useEffect(() => { void fetchSettings() }, [fetchSettings])

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/workouts'))

  const undoMade = useAsyncAction(async () => {
    if (!made) return
    await client.programAPI.removeDay(made.programId, made.dayId)
    setMade(null)
  }, t('common.saveFailed'))

  const remove = useAsyncAction(async () => {
    // What is on its way goes first; what waits for signal goes with the workout.
    await edits.settled()
    await client.workoutAPI.delete(id)
    edits.forget()
    goBack()
  }, t('workouts.deleteFailed'))

  if (edits.loading) return <Loading />
  if (!workout) {
    return (
      <Screen maxWidth="medium">
        <View className="flex-1 py-4">
          <ErrorState
            size="page"
            title={t('workouts.detail.loadFailed')}
            message={edits.error ? uiMessage(edits.error) : t('workouts.detail.gone')}
            onRetry={edits.reload}
            secondary={<Button title={t('workouts.detail.backToWorkouts')} variant="secondary" onPress={goBack} />}
          />
        </View>
      </Screen>
    )
  }

  const row = rowOfWorkout(workout)
  const sets = countWorkingSets(workout)
  const volume = displayVolume(calcVolume(workout), unit)
  const distance = workoutDistance(workout)
  const minutes = Math.round(workout.duration / 60)
  const day = formatDay(workoutDay(workout), 'weekdayMonthDayLong')
  const length = minutes > 0 ? t('workouts.page.minutes', { count: minutes, n: formatNumber(minutes, { decimals: 0, grouped: true }) }) : ''
  const when = [day, length].filter(Boolean).join(', ')
  const bests = edits.bests.filter((b) => workout.exercises.some((e) => e.sets.some((s) => s.id === b.set_id)))
  const bestIds = new Set(bests.map((b) => b.set_id))
  const counted = t('common.count.sets', { count: sets })
  const newBests = bests.length ? t('history.bests', { count: bests.length }) : ''
  const facts = [
    counted,
    volume > 0 && unit ? `${formatNumber(volume, { decimals: 0, grouped: true })} ${unit}` : '',
    distance > 0 ? formatDistance(distance, unit) : '',
    newBests,
  ].filter(Boolean).join(', ')
  const groups = row.exercises.map((e) => e.sets)

  const target: SetTarget | null = (() => {
    const exercise = open && workout.exercises.find((e) => e.key === open.ex)
    const found = exercise && places(exercise).find((p) => p.set.key === open.set)
    return exercise && found ? { exercise, ...found } : null
  })()
  const editName = () => setDetail('name')
  const editWhen = () => setDetail('when')
  const editNote = () => setDetail('note')
  const changeSet = (patch: SetPatch) => target && edits.change({ t: 'set', ex: target.exercise.key, set: target.set.key, patch })
  const removeSet = () => target && edits.change({ t: 'removeSet', ex: target.exercise.key, set: target.set.key })
  const changeInfo = (patch: Extract<WorkoutChange, { t: 'info' }>['patch']) => edits.change({ t: 'info', patch })


  const addSet = (ex: EditExercise, values = ex.sets[ex.sets.length - 1], at = ex.sets.length) => {
    const key = uuidV4()
    edits.change({
      t: 'addSet', ex: ex.key, key, at,
      values: values ? { reps: values.reps, weight: values.weight, duration: values.duration ?? 0, distance: values.distance ?? 0, rpe: values.rpe ?? 0, is_warmup: !!values.is_warmup } : { reps: 0, weight: 0 },
    })
  }
  const title = workoutTitle(workout)
  const addExercise = (exercise: Exercise) => {
    const key = uuidV4()
    setPicking(false)
    edits.change({
      t: 'addExercise', at: workout.exercises.length,
      row: { key, exercise_id: exercise.id, exercise, notes: '', rest_seconds: restDefault, superset_group: null, sets: [{ key: uuidV4(), set_number: 1, reps: 0, weight: 0 }] },
    })
  }
  const removeExercise = (ex: EditExercise) => {
    // A workout with no exercise is one to delete.
    if (workout.exercises.length < 2) { setOnlyOne(true); return }
    edits.change({ t: 'removeExercise', ex: ex.key })
  }

  const rows = (next: EditExercise[]) => edits.change({ t: 'rows', rows: exerciseRows(next) })
  const move = (from: number, to: number) => rows(normaliseSupersets(moveItem(workout.exercises, from, to)))
  const openOrder = () => setOrdering(true)
  const editExercise = (ex: string, patch: Extract<WorkoutChange, { t: 'exercise' }>['patch']) => edits.change({ t: 'exercise', ex, patch })

  // What an exercise's own menu offers: its sets, rest, note and place, and the superset it is in.
  const exerciseActions = (ex: EditExercise) => {
    const i = workout.exercises.indexOf(ex)
    const linked = isLinkedToNext(workout.exercises, i)
    const last = i === workout.exercises.length - 1
    return [
      { label: t('workouts.page.addSet'), icon: Plus, onSelect: () => addSet(ex) },
      { label: t('workouts.page.restTitle'), icon: Clock, onSelect: () => setDetail({ ex: ex.key, line: 'rest' }) },
      { label: t('common.notes'), icon: FileText, onSelect: () => setDetail({ ex: ex.key, line: 'note' }) },
      ...(!last && !linked ? [{ label: t('workouts.page.supersetNext', { name: workout.exercises[i + 1].exercise?.name ?? '' }), icon: Link2, onSelect: () => rows(linkWithNext(workout.exercises, i)) }] : []),
      ...(linked ? [{ label: t('workouts.page.unlinkNext', { name: workout.exercises[i + 1].exercise?.name ?? '' }), icon: Unlink2, onSelect: () => rows(unlinkFromNext(workout.exercises, i)) }] : []),
      { label: t('workouts.page.removeExercise'), icon: Trash2, destructive: true, onSelect: () => removeExercise(ex) },
    ]
  }

  const again = () => {
    if (!running) useWorkoutSession.getState().startSession(title, sessionFromWorkout(workout))
    router.navigate('/workouts/active')
  }
  const againButton = (
    <Button
      title={running ? t('workouts.page.backToRunning') : t('workouts.page.again')}
      icon={Repeat}
      onPress={again}
    />
  )

  const exercise = (ex: EditExercise, grouped: boolean) => {
    const type = trackingTypeOf(ex.exercise)
    const name = ex.exercise?.name ?? t('workouts.form.exerciseFallback')
    const href = `/workouts/exercise/${ex.exercise_id}` as Href
    const rest = restOn && !grouped && ex.rest_seconds ? t('workouts.page.rest', { rest: fmtClock(ex.rest_seconds) }) : ''
    return (
      <View key={ex.key} className={grouped ? 'px-2 py-2' : 'mt-3'}>
        <View className="flex-row items-center gap-1">
          <Pressable
            {...linkProps(href as string, () => router.push(href))}
            accessibilityLabel={name}
            className={`min-h-11 min-w-0 flex-1 flex-row items-center gap-1.5 active:opacity-60 ${interactive('hover:opacity-80', { inset: true })}`}
          >
            <AppText variant="subheading" headingLevel={2} className="shrink text-[17px] leading-[22px]">{shortExerciseName(name)}</AppText>
            <ChevronRight size={17} color={colors.txMuted} />
          </Pressable>
          {rest ? <AppText variant="caption">{rest}</AppText> : null}
          <Menu label={t('workouts.page.exerciseOptions', { name })} title={name} items={exerciseActions(ex)} className={MENU_BOX}>
            <Icon icon={MoreVertical} size="md" color={colors.txSecondary} />
          </Menu>
        </View>
        <View className="flex-row flex-wrap items-start gap-x-2 gap-y-2">
          {places(ex).map(({ set, number }) => (
            <SetDisc
              key={set.key} set={set} type={type} unit={unit} number={number}
              best={set.id !== undefined && bestIds.has(set.id)}
              onPress={() => setOpen({ ex: ex.key, set: set.key })}
            />
          ))}
          {!ex.sets.length ? <TextLink title={t('workouts.page.addSet')} label={`${t('workouts.page.addSet')}, ${name}`} onPress={() => addSet(ex)} /> : null}
        </View>
        {ex.notes ? <AppText variant="body" color="secondary" className="mt-1">{ex.notes}</AppText> : null}
      </View>
    )
  }

  const head = (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('workouts.page.renameLabel', { name: title })}
        onPress={editName}
        className={`min-h-11 justify-center active:opacity-60 ${interactive('hover:opacity-85', { inset: true })}`}
      >
        <AppText variant="display" headingLevel={1} className="font-display text-[34px] leading-[39px]">{title}</AppText>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('workouts.page.whenLabel', { when })}
        onPress={editWhen}
        className={`min-h-11 justify-center active:opacity-60 ${interactive('hover:opacity-85', { inset: true })}`}
      >
        <AppText variant="body" color="secondary">{when}</AppText>
      </Pressable>
      <LoadedBar groups={groups} />
      <AppText variant="subheading" className="mt-2 text-[17px] leading-[23px]">{facts}</AppText>
      {wide ? <View className="mt-5 max-w-[380px]">{againButton}</View> : null}
    </View>
  )

  const lifts = (
    <View>
      <SupersetList rows={workout.exercises} restOn={restOn} renderMember={(ex, slot) => exercise(ex, slot.grouped)} />
      {workout.notes ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('workouts.page.noteLabel', { note: workout.notes })}
          onPress={editNote}
          className={`mt-3 min-h-11 justify-center active:opacity-60 ${interactive('hover:opacity-85', { inset: true })}`}
        >
          <AppText variant="body" color="secondary">{t('workouts.page.quoted', { note: workout.notes })}</AppText>
        </Pressable>
      ) : null}
      <Pressable
        accessibilityRole="button"
        onPress={() => setPicking(true)}
        className={`mt-3 min-h-12 flex-row items-center gap-2 border-t border-surface-border active:opacity-60 ${interactive('hover:opacity-80', { inset: true })}`}
      >
        <Plus size={18} color={accent} />
        <AppText variant="bodySemibold" style={{ color: accent }}>{t('common.addExercise')}</AppText>
      </Pressable>
    </View>
  )

  return (
    <Screen maxWidth={wide ? 'wide' : 'medium'}>
      <View className="flex-row items-center pt-2">
        <View className="-ml-2 mr-auto">
          <IconButton icon={ArrowLeft} label={t('common.back')} onPress={goBack} variant="ghost" size="md" />
        </View>
        <IconButton icon={Share} label={t('workouts.page.share')} onPress={() => setSharing(true)} variant="ghost" size="md" />
        {/* At its button on a wide window; a sheet on a phone. */}
        <Menu
          label={t('workouts.page.more')}
          title={title}
          className={MENU_BOX}
          items={[
            { label: t('workouts.page.when'), icon: CalendarDays, onSelect: editWhen },
            { label: t('workouts.page.rename'), icon: Edit2, onSelect: editName },
            { label: t('common.notes'), icon: FileText, onSelect: editNote },
            ...(workout.exercises.length > 1 ? [{ label: t('workouts.page.order'), icon: ArrowUpDown, onSelect: openOrder }] : []),
            ...(info?.program_edits ? [{ label: t('workouts.page.makeDay'), icon: BookOpen, onSelect: () => setMaking(true) }] : []),
            { label: t('workouts.detail.deleteLabel'), icon: Trash2, destructive: true, onSelect: () => setConfirming(true) },
          ]}
        >
          <Icon icon={MoreVertical} size="lg" color={colors.txPrimary} />
        </Menu>
      </View>
      <ScrollView
        style={edgeBleed.style}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: edgeBleed.pad, paddingBottom: wide ? 32 + barInset : 72 }}
      >
        {edits.failure ? (
          <View className="mb-3">
            <Alert variant="error" size="compact">{apiErrorMessage(edits.failure, t('common.saveFailed'))}</Alert>
            <View className="flex-row justify-end"><TextLink title={t('common.close')} onPress={edits.dismiss} /></View>
          </View>
        ) : null}
        {edits.waiting ? (
          <View className="mb-3">
            <Alert variant="warning" size="compact">{t('workouts.page.waiting')}</Alert>
            <View className="flex-row justify-end"><TextLink title={t('common.tryAgain')} onPress={edits.retry} /></View>
          </View>
        ) : null}
        {onlyOne ? <Alert variant="warning" size="compact" className="mb-3">{t('workouts.page.onlyExercise')}</Alert> : null}
        {made && undoMade.error ? <Alert variant="error" size="compact" className="mb-3">{undoMade.error}</Alert> : null}
        {made ? (
          <View className="mb-3 flex-row items-center justify-between gap-3">
            <AppText variant="bodySemibold" className="min-w-0 flex-1" accessibilityLiveRegion="polite">{t('workouts.page.dayMade', { program: made.programName })}</AppText>
            <TextLink
              title={t('common.undo')}
              onPress={() => { void undoMade.run() }}
            />
          </View>
        ) : null}
        {wide ? (
          <View className="flex-row items-start gap-14">
            <View className="min-w-0 flex-1">{head}</View>
            <View className="min-w-0 flex-1">{lifts}</View>
          </View>
        ) : (
          <View>{head}{lifts}</View>
        )}
      </ScrollView>
      {!wide ? <View style={{ paddingTop: 8, paddingBottom: 8 + barInset }}>{againButton}</View> : null}

      {edits.undo ? (
        <Toast
          key={edits.undo.id}
          title={t(UNDO_TITLE[edits.undo.change.t])}
          action={{ label: t('common.undo'), onPress: edits.takeBack }}
          onDismiss={edits.closeUndo}
          autoDismissMs={UNDO_MS}
          className={wide ? '' : 'bottom-24'}
        />
      ) : null}

      <SetSheet
        target={target}
        onClose={() => setOpen(null)}
        onChange={changeSet}
        onAdd={(values) => target && addSet(target.exercise, values as EditExercise['sets'][number], target.exercise.sets.indexOf(target.set) + 1)}
        onRemove={removeSet}
      />
      <DetailSheet detail={detail} workout={workout} onClose={() => setDetail(null)} onChange={changeInfo} onExercise={editExercise} />
      <ReorderExercisesSheet
        open={ordering}
        names={workout.exercises.map((e) => e.exercise?.name ?? t('workouts.form.exerciseFallback'))}
        rowKeys={workout.exercises.map((e) => e.key)}
        groups={workout.exercises.map((e) => e.superset_group)}
        onMove={move}
        onClose={() => setOrdering(false)}
      />
      {picking ? <ExercisePicker selectedIds={workout.exercises.map((e) => e.exercise_id)} onSelect={addExercise} onClose={() => setPicking(false)} /> : null}
      <ShareWorkout
        open={sharing} onClose={() => setSharing(false)} name={title} unit={unit} groups={groups}
        line={[counted, length, newBests].filter(Boolean).join(', ')} best={bests[0]}
      />
      <ProgramDaySheet open={making} workout={workout} onClose={() => setMaking(false)} onAdded={setMade} />
      <ConfirmSheet
        {...deleteConfirmProps({ title: t('workouts.deleteConfirmTitle'), name: title })}
        open={confirming}
        busy={remove.busy}
        error={remove.error}
        onConfirm={() => { void remove.run() }}
        onCancel={() => { setConfirming(false); remove.reset() }}
      />
    </Screen>
  )
}
