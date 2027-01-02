import { useCallback, useEffect, useRef, useState } from 'react'
import { Image, Platform, Pressable, ScrollView, View, useWindowDimensions, type ScrollViewInstance } from 'react-native'
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Archive, ArchiveRestore, BookOpen, Camera, ChevronLeft, Dumbbell, ImagePlus, Merge, MoreHorizontal, Play, Plus, Repeat, Trash2 } from '../ui/icons'
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import { shortExerciseName,
  apiErrorMessage, useAsyncAction,
  customExerciseMerge,
  customExercisePhotos,
  customExercises,
  uiMessage,
  dayLabel,
  hasEquipmentToShow,
  trackingTypeOf,
  type Exercise,
  type UiMessage, useTranslation
} from '@lyftr/shared'
import { interactive, PRESS, TOUCH_MIN } from '../ui/interaction'
import { ActionSheet, AppText, Button, ErrorState, Menu, Screen, scrollBleed, Toast, editAction, linkProps, type SheetAction } from '../ui'
import { Sky } from '../ui/Sky'
import { MuscleDiagram } from './MuscleDiagram'
import { TipsUsed } from '../pro/TipsUsed'
import { HistorySection } from './history/HistorySection'
import { client, useServerInfo, useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { cameraSupported, uploadPart, type ExercisePhoto, type PhotoSource } from '../../lib/exercisePhoto'
import { useExercisePhoto } from '../../hooks/useExercisePhoto'
import { useQueuedWords } from '../../lib/onPhone'
import { usePhotoPicker } from '../../hooks/usePhotoPicker'
import { useTheme } from '../../theme/useTheme'
import { equipmentLabel, muscleChipLabel } from '../../utils/exerciseUtils'
import { useTabBarInset } from '../shell/barLayout'
import { BodyFigures, MovingFigure } from '../figures/ExerciseFigure'
import { useFigure, useFigureGround } from '../figures/useFigure'
import { cataloguePhoto } from './cataloguePhoto'
import { ExerciseImage } from './ExerciseImage'
import { ExerciseMotion } from './ExerciseMotion'
import { MergeExerciseSheet } from './MergeExerciseSheet'
import { TRACKING_TYPE_OPTIONS } from './exerciseOptions'
import { TrackingTypeSheet } from './TrackingTypeSheet'
import { exerciseObject, StepRow, shownSteps } from './HowTo'
import { writtenSteps } from './writtenSteps'
import { ProgramPicker } from './ProgramPicker'
import { OBJECT_IMAGES } from '../ui/objects/images'
import { useStartWithExercise } from '../exercises/useStartWithExercise'
import { useDueDay, type Due } from '../exercises/useDueDay'
import { useDisplayUnit } from '../../lib/useUnitKnown'
import { goals } from '../../shop/goals'

// An exercise's page: the movement in the sky, the name, what you have done with it (history/),
// the muscles and the steps, with one button pinned at the foot. Tracking, the program and, on one of
// your own, edit, photo, merge and put away are in the menu.
//
// This is the SHARED screen body: it's mounted by a thin route in every tab stack that
// links to an exercise (workouts/exercise/[id] + programs/exercise/[id]). Duplicating the
// route per stack (rather than one route in the workouts stack) is what keeps back working
// — pushing a workouts-tab route from the programs tab jumps tabs and strands the back
// stack. `backFallback` is where a deep-link with no history returns to (its own tab root).

// The movement is three wide to two high, the whole frame, and no taller than this.
const MOST_PICTURE = 320

// Back and the menu: on a picture they sit in light discs, which read on any photo.
function RoundButton({ label, onPress, disc, disabled, children }: { label: string; onPress: () => void; disc: boolean; disabled?: boolean; children: React.ReactNode }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} className={`h-11 w-11 items-center justify-center rounded-full ${disc ? 'bg-surface-base/85' : ''} ${disabled ? 'opacity-40' : ''} ${PRESS.control} ${interactive('hover:opacity-80')}`}>
      {children}
    </Pressable>
  )
}

// The how-to's steps, each cut to its first sentence; a tap unfolds one.
function Steps({ exercise, answered, addHref, onAdd }: { exercise: Exercise; answered: boolean; addHref?: string; onAdd?: () => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set())
  // While the running workout's copy stands in, missing steps are "not known yet": nothing stands in
  // for them until the answer has said there are none.
  const catalogueOnPhone = !exercise.is_custom && Platform.OS !== 'web'
  if (!answered && !catalogueOnPhone && writtenSteps(exercise).length === 0) return null
  const steps = shownSteps(t, exercise)
  // On a phone only our own lines are shown, and a lift without them has no such part.
  if (catalogueOnPhone && steps.length === 0) return null
  const toggle = (i: number) => setOpen((o) => {
    const next = new Set(o)
    if (!next.delete(i)) next.add(i)
    return next
  })
  return (
    <View>
      <AppText variant="heading" headingLevel={2} className="mb-1">{t('exercises.detail.howTo')}</AppText>
      {steps.map((step, i) => (
        <StepRow key={`${i}:${step.first}`} step={step} number={exercise.is_custom ? undefined : i + 1} open={open.has(i)} onToggle={() => toggle(i)} onPlace={() => {}} />
      ))}
      {steps.length > 0 ? null : addHref && onAdd ? (
        <Pressable {...linkProps(addHref, onAdd)} className={`min-h-[44px] justify-center ${interactive('hover:opacity-80')}`}>
          <AppText variant="bodySemibold" color="brand">{t('exercises.custom.addInstructions')}</AppText>
        </Pressable>
      ) : (
        <AppText variant="body" color="muted">{t('exercises.detail.noInstructions')}</AppText>
      )}
    </View>
  )
}

// Web's loading state: a centered pulsing Dumbbell (animate-pulse). Reanimated opacity
// loop is the RN analog (CSS keyframes have no RN equivalent).
function LoadingPulse() {
  const { brand } = useTheme()
  const o = useSharedValue(1)
  useEffect(() => {
    o.value = withRepeat(withTiming(0.4, { duration: 600, easing: Easing.inOut(Easing.ease) }), -1, true)
    return () => cancelAnimation(o)
  }, [o])
  const style = useAnimatedStyle(() => ({ opacity: o.value }))
  return (
    <Screen>
      <View className="items-center justify-center py-20">
        <Animated.View style={style}>
          <Dumbbell size={24} color={brand.cyan} />
        </Animated.View>
      </View>
    </Screen>
  )
}

export function ExerciseDetailScreen({ backFallback }: { backFallback: Href }) {
  const barInset = useTabBarInset()
  const { t } = useTranslation()
  const { exerciseId, merged } = useLocalSearchParams<{ exerciseId: string; merged?: string }>()
  const session = useWorkoutSession((s) => s.session)
  const shownUnit = useDisplayUnit()
  const fetchSettings = useSettingsStore((s) => s.fetch)
  // A bookmarked or redirected link opens here first, before any screen has read the unit.
  useEffect(() => {
    fetchSettings()
  }, [fetchSettings])
  const { colors, accent } = useTheme()
  const { lg } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg

  // Deep links can land here with no history — fall back to the originating tab's root.
  const goBack = () => (router.canGoBack() ? router.back() : router.replace(backFallback))

  const [exercise, setExercise] = useState<Exercise | null>(null)
  const [imgFailed, setImgFailed] = useState(false)
  const { figure, onFigureError, figureWaits, body } = useFigure(exercise)
  const figureGround = useFigureGround()
  const [room, setRoom] = useState(0)
  const [loading, setLoading] = useState(true)
  // Whether the server has answered (or failed to) for the exercise on screen.
  const [answered, setAnswered] = useState(false)
  // A UiMessage rather than a sentence, so a failure already on screen follows a language switch.
  const [error, setError] = useState<UiMessage | null>(null)
  // Bumping this re-runs the load effect — three lines, rather than restructuring a
  // working effect to gain a retry button.
  const [retryKey, setRetryKey] = useState(0)
  const serverInfo = useServerInfo()
  const canManage = customExercises(serverInfo)
  const photosOn = customExercisePhotos(serverInfo)
  const mergeOn = customExerciseMerge(serverInfo)
  const pickPhoto = usePhotoPicker()
  const words = useQueuedWords()
  const { width: windowWidth } = useWindowDimensions()
  const scroll = useRef<ScrollViewInstance>(null)
  const musclesAt = useRef(0)
  const restAt = useRef(0)
  const [never, setNever] = useState(false)
  const [picking, setPicking] = useState(false)
  const [sourceOpen, setSourceOpen] = useState(false)
  // A photo that did not go up, kept so it can be sent again from the same sheet.
  const [unsent, setUnsent] = useState<{ photo: ExercisePhoto; why: string } | null>(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const heroPhoto = useExercisePhoto(exercise?.id ?? 0, 'full', exercise?.photo_id)
  const [menuOpen, setMenuOpen] = useState(false)
  const [merging, setMerging] = useState(false)
  const [trackingOpen, setTrackingOpen] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [toast, setToast] = useState<{ title: string; variant: 'success' | 'error'; action?: { label: string; onPress: () => void } } | null>(null)
  // Arriving from a merge: say it worked, once (the param is cleared so a re-render or back does not repeat it).
  useEffect(() => {
    if (!merged) return
    setToast({ variant: 'success', title: t('exercises.custom.merge.done', { from: merged }) })
    router.setParams({ merged: undefined })
  }, [merged, t])

  const start = useStartWithExercise(exercise)
  const addable = !!serverInfo?.program_edits && !!exercise && !exercise.archived
  const due = useDueDay(addable && !session, Number(exerciseId))
  const adding = useAsyncAction(async (target: Due) => {
    const name = dayLabel(target.day, target.day.order_index)
    const undo = await due.add(target)
    setToast({
      variant: 'success',
      title: t('exercises.detail.added', { day: name }),
      action: { label: t('common.undo'), onPress: () => { setToast(null); void undo().catch((err) => setToast({ variant: 'error', title: apiErrorMessage(err, t('exercises.detail.addFailed')) })) } },
    })
  }, t('exercises.detail.addFailed'))
  useEffect(() => { if (adding.failureKey) setToast({ variant: 'error', title: adding.error }) }, [adding.failureKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const mergedInto = exercise?.merged_into_id
  const [target, setTarget] = useState('')
  useEffect(() => {
    setTarget('')
    if (!mergedInto) return
    let cancelled = false
    client.exerciseAPI.get(mergedInto).then((ex) => { if (!cancelled) setTarget(ex.name) }).catch(() => {})
    return () => { cancelled = true }
  }, [mergedInto])

  useEffect(() => {
    const id = Number(exerciseId)
    if (!id) { goBack(); return }

    // The running workout's copy stands in when the server cannot be reached. A catalog exercise's
    // also shows at once, but it may have come without its steps, so the server is still asked. A
    // custom one can be renamed or archived from this page, so its copy is only the fallback.
    const fromSession = session?.exercises.find((e) => e.exercise_id === id)?.exercise
    if (fromSession && !fromSession.is_custom) {
      setExercise((shown) => (shown?.id === id ? shown : fromSession))
      setLoading(false)
    }
    setAnswered(false)
    const exercisePromise = client.exerciseAPI.get(id).catch((err) => { if (fromSession) return fromSession; throw err })

    let cancelled = false
    exercisePromise
      .then((ex) => { if (!cancelled) setExercise(ex) })
      .catch((err) => { if (!cancelled) setError({ key: 'errors.unknown', cause: err }) })
      .finally(() => { if (!cancelled) { setLoading(false); setAnswered(true) } })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exerciseId, retryKey])

  // Back from the edit page (or any page that can change this exercise) shows what it now holds.
  // Only a custom exercise can change under us; a catalog one has nothing to revalidate.
  const editable = useRef(false)
  editable.current = !!exercise?.is_custom
  const focusedOnce = useRef(false)
  useFocusEffect(useCallback(() => {
    if (!focusedOnce.current) { focusedOnce.current = true; return }
    if (editable.current) setRetryKey((k) => k + 1)
  }, []))

  // A dropped connection used to goBack() — off the screen, no explanation, nothing to
  // retry. Say what happened and leave them where they tapped.
  if (error) {
    return (
      <Screen>
        <ErrorState
          size="page"
          title={t('exercises.detail.loadFailed')}
          message={uiMessage(error)}
          onRetry={() => { setError(null); setRetryKey((k) => k + 1) }}
          secondary={<Button title={t('common.goBack')} variant="secondary" onPress={goBack} />}
        />
      </Screen>
    )
  }

  if (loading || !exercise) return <LoadingPulse />

  const custom = !!exercise.is_custom
  // A merged exercise is a closed record (the merge can't be undone): it keeps its banner and link
  // to the one that replaced it, and offers nothing to change.
  const showActions = custom && canManage && !exercise.merged_into_id
  const detailPath = (id: number) => `${String(backFallback)}/exercise/${id}`
  // The running workout reads the type from its own copy of the exercise, so it is told here; the
  // toast says so only when this exercise is in it.
  const trackingChanged = (updated: Exercise) => {
    setExercise(updated)
    const inSession = !!session?.exercises.some((e) => e.exercise_id === updated.id)
    if (inSession) useWorkoutSession.getState().setExerciseTrackingType(updated.id, trackingTypeOf(updated))
    setToast({ variant: 'success', title: t(inSession ? 'exercises.tracking.changedInWorkout' : 'exercises.tracking.changed') })
  }
  // Archiving is one tap and easy to reverse, so it is undone from its toast rather than confirmed.
  const setArchived = async (archive: boolean) => {
    if (archiving) return
    const restoring = !archive
    setArchiving(true)
    try {
      const updated = restoring
        ? await client.exerciseAPI.unarchive(exercise.id)
        : await client.exerciseAPI.archive(exercise.id)
      setExercise(updated)
      setToast({
        variant: 'success',
        title: t(restoring ? 'exercises.custom.actions.unarchived' : 'exercises.custom.actions.archived'),
        action: restoring ? undefined : { label: t('common.undo'), onPress: () => { void setArchived(false) } },
      })
    } catch (err) {
      setToast({
        variant: 'error',
        title: apiErrorMessage(err, t(restoring ? 'exercises.custom.actions.unarchiveFailed' : 'exercises.custom.actions.archiveFailed')),
      })
    } finally {
      setArchiving(false)
    }
  }
  // Photo changes apply at once and the screen updates from the server's answer, the same as archive.
  const sendPhoto = async (photo: ExercisePhoto) => {
    setPhotoBusy(true)
    setUnsent(null)
    try {
      setExercise(await client.exerciseAPI.uploadPhoto(exercise.id, uploadPart(photo)))
      setToast({ variant: 'success', title: t('exercises.custom.photo.updated') })
    } catch (err) {
      setUnsent({ photo, why: apiErrorMessage(err, words.photoFailed) })
      setSourceOpen(true)
    } finally {
      setPhotoBusy(false)
    }
  }
  const changePhoto = async (source: PhotoSource) => {
    if (photoBusy) return
    const out = await pickPhoto(source)
    if (!out) return
    if ('error' in out) { setToast({ variant: 'error', title: out.error }); return }
    await sendPhoto(out.photo)
  }
  const removePhoto = async () => {
    if (photoBusy) return
    setPhotoBusy(true)
    try {
      setExercise(await client.exerciseAPI.deletePhoto(exercise.id))
      setToast({ variant: 'success', title: t('exercises.custom.photo.removed') })
    } catch (err) {
      setToast({ variant: 'error', title: apiErrorMessage(err, t('exercises.custom.photo.removeFailed')) })
    } finally {
      setPhotoBusy(false)
    }
  }
  const sourceActions: SheetAction[] = [
    { label: t('exercises.custom.photo.choose'), icon: ImagePlus, onPress: () => { void changePhoto('library') } },
    ...(cameraSupported ? [{ label: t('exercises.custom.photo.take'), icon: Camera, onPress: () => { void changePhoto('camera') } }] : []),
  ]
  if (cameraSupported) sourceActions.reverse()
  if (exercise.photo_id) sourceActions.push({ label: t('exercises.custom.photo.remove'), icon: Trash2, destructive: true, onPress: () => { void removePhoto() } })
  const unsentNote = unsent ? (
    <View accessibilityLiveRegion="polite" className="mt-2 flex-row items-center gap-3 rounded-2xl border border-surface-border px-3 py-2">
      <View className="min-w-0 flex-1">
        <AppText variant="bodySemibold">{words.photoNotUp}</AppText>
        <AppText variant="caption" color="secondary">{unsent.why}</AppText>
      </View>
      <Pressable accessibilityRole="button" onPress={() => { setSourceOpen(false); void sendPhoto(unsent.photo) }} className={`min-h-11 min-w-11 items-center justify-center px-2 ${PRESS.control}`}>
        <AppText variant="bodySemibold" color="brand">{t('exercises.custom.photo.again')}</AppText>
      </Pressable>
    </View>
  ) : null
  const editPath = `${detailPath(exercise.id)}/edit`
  const openEdit = () => router.push(editPath as unknown as Href)

  // The pinned button: the running workout first, then the day that is up next, else a workout of its own.
  const toDue = !start.running ? due.due : null
  const primary = exercise.merged_into_id ? null : toDue
    ? { title: t('exercises.detail.addTo', { day: due.name }), icon: Plus, run: () => { void adding.run(toDue) } }
    : { title: t(start.labelKey), icon: start.icon, run: start.run }
  // A catalog exercise's tracking type is changed here (a custom one's is in its form). Not offered
  // by a server that does not send it: it has no endpoint to save to.
  const canTrack = !custom && exercise.tracking_type !== undefined
  const trackingLabel = t(TRACKING_TYPE_OPTIONS.find((o) => o.value === trackingTypeOf(exercise))?.labelKey ?? 'exercises.tracking.option.weight_reps')
  const menuActions: SheetAction[] = [
    ...(toDue ? [{ label: t(start.labelKey), icon: Play, onPress: start.run }] : []),
    ...(addable ? [{ label: t('exercises.detail.addToProgram'), icon: BookOpen, onPress: () => setPicking(true) }] : []),
    ...(canTrack ? [{ label: t('exercises.detail.log', { type: trackingLabel }), icon: Repeat, onPress: () => setTrackingOpen(true) }] : []),
    ...(!showActions ? [] : [
    editAction(openEdit),
    ...(photosOn ? [
      { label: t('exercises.custom.actions.photo'), icon: Camera, onPress: () => setSourceOpen(true) },
      // Also here, not only in that sheet: taking a photo off was one tap from the menu.
      ...(exercise.photo_id ? [{ label: t('exercises.custom.photo.remove'), icon: Trash2, destructive: true, onPress: () => { void removePhoto() } }] : []),
    ] : []),
    ...(exercise.tracking_type !== undefined ? [{ label: t('exercises.detail.log', { type: trackingLabel }), icon: Repeat, onPress: openEdit }] : []),
    ...(mergeOn ? [{ label: t('exercises.custom.actions.merge'), icon: Merge, onPress: () => setMerging(true) }] : []),
    exercise.archived
      ? { label: t('exercises.custom.actions.unarchive'), icon: ArchiveRestore, onPress: () => { void setArchived(false) } }
      : { label: t('exercises.custom.actions.archive'), icon: Archive, onPress: () => { void setArchived(true) } },
    ]),
  ]
  // The web gets the anchored dropdown the cards use; a phone gets the sheet, with the exercise it acts on in its header.
  const actionsButton = (disc: boolean) => {
    if (menuActions.length === 0) return null
    const busy = archiving || photoBusy
    const dots = <MoreHorizontal size={22} color={colors.txPrimary} />
    return Platform.OS === 'web' ? (
      <Menu
        label={t('exercises.custom.actions.menu')}
        items={menuActions.map((a) => ({ label: a.label, icon: a.icon, destructive: a.destructive, onSelect: a.onPress }))}
        disabled={busy}
        className="rounded-full"
      >
        <View className={`h-11 w-11 items-center justify-center rounded-full ${disc ? 'bg-surface-base/85' : ''}`}>{dots}</View>
      </Menu>
    ) : (
      <RoundButton label={t('exercises.custom.actions.menu')} onPress={() => setMenuOpen(true)} disc={disc} disabled={busy}>{dots}</RoundButton>
    )
  }
  const overlays = (
    <>
      {Platform.OS !== 'web' ? (
        <ActionSheet
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          header={
            <View className="flex-row items-center gap-3">
              <ExerciseImage sky exercise={exercise} url={exercise.image_url} photo={{ exerciseId: exercise.id, photoId: exercise.photo_id }} size="hero" />
              <View className="flex-1">
                <AppText variant="subheading" numberOfLines={2}>{shortExerciseName(exercise.name)}</AppText>
                {custom ? <AppText variant="caption" color="muted" numberOfLines={1} className="mt-0.5">{t('exercises.custom.badgeLabel')}</AppText> : null}
              </View>
            </View>
          }
          actions={menuActions}
        />
      ) : null}
      {picking ? (
        <ProgramPicker title={t('exercises.detail.addToProgram')} onClose={() => setPicking(false)} onSelect={(program, day) => { setPicking(false); void adding.run({ program, day }) }} />
      ) : null}
      {showActions ? (
        <>
          <ActionSheet open={sourceOpen} title={shortExerciseName(exercise.name)} subtitle={t('exercises.custom.photo.sourceTitle')} actions={sourceActions} note={unsentNote} onClose={() => setSourceOpen(false)} />
          <MergeExerciseSheet
            source={exercise}
            open={merging}
            onClose={() => setMerging(false)}
            onMerged={(result) => { setMerging(false); router.replace({ pathname: detailPath(result.into.id), params: { merged: shortExerciseName(exercise.name) } } as unknown as Href) }}
          />
        </>
      ) : null}
      {canTrack ? <TrackingTypeSheet exercise={exercise} open={trackingOpen} onClose={() => setTrackingOpen(false)} onChanged={trackingChanged} /> : null}
    </>
  )
  const toastView = toast ? <Toast variant={toast.variant} title={toast.title} action={toast.action} onDismiss={() => setToast(null)} /> : null

  // A custom exercise's own picture replaces the catalog movement; while it loads its space is held
  // so the page does not jump, and a failed load leaves the thing it is done with.
  const hasOwnPhoto = !!exercise.photo_id
  const catalogue = cataloguePhoto(exercise.image_url)
  const lost = !figure && !figureWaits && !body && (hasOwnPhoto ? heroPhoto.failed : imgFailed)
  const hasImage = !lost && (!!figure || figureWaits || body || hasOwnPhoto || !!catalogue)
  const heroSource = hasOwnPhoto ? (heroPhoto.uri ? { uri: heroPhoto.uri } : undefined) : { uri: catalogue }
  const heroEnd = hasOwnPhoto ? undefined : cataloguePhoto(exercise.image_url_end)
  const object = OBJECT_IMAGES[exerciseObject(exercise)]

  const bar = (disc: boolean) => (
    <View pointerEvents="box-none" className="flex-row items-center justify-between px-3 py-1">
      <RoundButton label={t('common.back')} onPress={goBack} disc={disc}><ChevronLeft size={24} color={colors.txPrimary} /></RoundButton>
      {actionsButton(disc)}
    </View>
  )
  const picture = (column: boolean) => (hasImage ? (
    <View testID="exercise-top">
      {/* The box is the photo's own shape, so nothing of it is cut off. */}
      <View className={column ? 'w-full overflow-hidden rounded-3xl' : 'w-full'} style={{ aspectRatio: 3 / 2, maxHeight: MOST_PICTURE }}>
        {figure || figureWaits || body ? <View testID="exercise-drawn" className="h-full w-full justify-center" onLayout={(e) => setRoom(e.nativeEvent.layout.height)} style={{ backgroundColor: column ? figureGround : undefined }}>{figure ? <MovingFigure name={figure} button onError={onFigureError} /> : body && room ? <BodyFigures exercise={exercise} height={room - 20} /> : null}</View>
          : heroSource ? <ExerciseMotion sky own={hasOwnPhoto} framed={column} source={heroSource} endUrl={heroEnd} onError={() => setImgFailed(true)} className="h-full w-full" /> : null}
      </View>
      {column ? null : <View pointerEvents="box-none" className="absolute left-0 right-0 top-1">{bar(true)}</View>}
    </View>
  ) : (
    <View testID="exercise-top">
      {column ? null : bar(false)}
      <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="items-center">
        <Image source={object} resizeMode="contain" style={{ width: 150, height: 150 }} />
      </View>
    </View>
  ))

  const equipment = hasEquipmentToShow(exercise.equipment) ? equipmentLabel(exercise.equipment) : null
  const what = [muscleChipLabel(exercise.muscle_group), equipment?.toLocaleLowerCase(), custom ? t('exercises.detail.yours') : null].filter(Boolean).join(', ')
  const short = shortExerciseName(exercise.name)
  const name = (
    <View className="gap-3">
      {/* A catalogue picture that is gone is not missed: the object stands there. */}
      {lost && hasOwnPhoto ? <AppText variant="caption" color="secondary">{words.photoMissing}</AppText> : null}
      <View>
        <AppText variant="title">{short}</AppText>
        <AppText variant="body" color="secondary" >{what}</AppText>
        {short !== exercise.name ? <AppText variant="caption">{exercise.name}</AppText> : null}
      </View>
      {goals ? <goals.ExerciseCard exercise={exercise} /> : null}
      {showActions && photosOn && !exercise.photo_id && !exercise.archived ? (
        <Pressable onPress={() => setSourceOpen(true)} accessibilityRole="button" className={`min-h-11 flex-row items-center gap-2 self-start ${PRESS.control}`}>
          <Camera size={18} color={accent} />
          <AppText variant="bodySemibold" color="brand">{t('workouts.howTo.addPhoto')}</AppText>
        </Pressable>
      ) : null}
      {custom && exercise.archived ? (
        <View className="flex-row flex-wrap items-center gap-x-3 rounded-2xl border border-surface-border bg-surface-raised px-3 py-2.5">
          <View className="min-w-[180px] flex-1">
          {exercise.merged_into_id ? (
            <AppText variant="bodySemibold">{target ? t('exercises.custom.mergedInto', { name: target }) : t('exercises.custom.mergedNote')}</AppText>
          ) : (
            <>
              <AppText variant="bodySemibold">{t('exercises.custom.actions.archived')}</AppText>
              <AppText variant="caption" color="secondary">{t('exercises.custom.archivedNote')}</AppText>
            </>
          )}
          </View>
          {!exercise.merged_into_id ? (
            <Pressable
              onPress={() => { void setArchived(false) }}
              disabled={archiving}
              accessibilityRole="button"
              style={{ minHeight: TOUCH_MIN }}
              className={`self-start justify-center rounded-lg ${PRESS.control} ${interactive('hover:opacity-80')}`}
            >
              <AppText variant="bodySemibold" style={{ color: accent }}>{t('exercises.custom.actions.unarchive')}</AppText>
            </Pressable>
          ) : null}
          {exercise.merged_into_id ? (
            <Pressable
              {...linkProps(detailPath(exercise.merged_into_id), () => router.replace(detailPath(exercise.merged_into_id!) as unknown as Href))}
              className={`min-h-[44px] justify-center ${PRESS.control}`}
            >
              <AppText variant="bodySemibold" style={{ color: accent }}>{t('exercises.custom.viewMerged')}</AppText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  )
  const muscles = exercise.muscle_group ? (
    <View onLayout={(e) => { musclesAt.current = e.nativeEvent.layout.y }}>
      <AppText variant="heading" headingLevel={2} className="mb-2">{t('exercises.detail.muscles')}</AppText>
      <MuscleDiagram exercise={exercise} words={body} />
    </View>
  ) : null
  const steps = <Steps exercise={exercise} answered={answered} addHref={showActions ? editPath : undefined} onAdd={showActions ? openEdit : undefined} />
  // One never done: how it is done comes first.
  const after = never ? <>{steps}{muscles}</> : <>{muscles}{steps}</>
  // The button that is pinned waits only to know what it is called; its room is held meanwhile.
  const action = primary ? (
    <View className="min-h-[52px]">
      {due.ready || start.running ? <Button title={primary.title} icon={primary.icon} onPress={primary.run} loading={adding.busy} /> : null}
    </View>
  ) : null
  const history = (arrange: (top: React.ReactNode, rest: React.ReactNode) => React.ReactNode) => (
    <HistorySection exercise={exercise} unit={shownUnit} listHref={`${detailPath(exercise.id)}/workouts`} onNever={setNever} arrange={arrange} />
  )

  // Wide web: what it is about and its button on the left, what belongs to it on the right.
  if (wide) {
    return (
      <SafeAreaView className="flex-1 bg-surface-base" edges={['top']}>
        <Sky page />
        <ScrollView ref={scroll} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 48 + barInset }}>
          <View className="mx-auto w-full max-w-6xl px-5 py-4">
            {bar(false)}
            {history((top, rest) => (
              <View className="flex-row items-start gap-8">
                <View className="gap-5" style={{ flexGrow: 6, flexShrink: 1, flexBasis: 0 }}>
                  {picture(true)}{name}{top}{action}
                </View>
                <View className="gap-6" style={{ flexGrow: 6, flexShrink: 1, flexBasis: 0 }} onLayout={(e) => { restAt.current = e.nativeEvent.layout.y }}>
                  {rest}<TipsUsed />{after}
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
        {overlays}{toastView}
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView className="flex-1 bg-surface-base" edges={['top']}>
      <Sky page />
      <ScrollView ref={scroll} style={scrollBleed} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
        {picture(false)}
        <View className="gap-4 px-5 pt-2" onLayout={(e) => { restAt.current = e.nativeEvent.layout.y }}>
          {name}
          {history((top, rest) => (top || rest ? <>{top}{rest}</> : null))}
          <TipsUsed />
          {after}
        </View>
      </ScrollView>
      {action ? <View className="px-5 pt-2" style={{ paddingBottom: 8 + barInset, maxWidth: windowWidth }}>{action}</View> : null}
      {overlays}{toastView}
    </SafeAreaView>
  )
}
