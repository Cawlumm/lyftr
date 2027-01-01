import { useCallback, useEffect, useRef, useState, type Ref } from 'react'
import { AccessibilityInfo, Keyboard, Platform, Pressable, ScrollView, Text, View, type PressableInstance, type TextInputInstance } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { haptic } from '../../lib/haptics'
import { router, usePathname } from 'expo-router'
import {
  ArrowUpDown, Dots, Flag, Minimise,
  Link2, StickyNote, Plus, Repeat, Timer, Trash2, Unlink2, Flame, Gauge, Minus,
} from '../ui/icons'
import { shortExerciseName,
  useAsyncAction, exerciseDone, sessionProgress, sessionTitle, setOrdinals, setProgress as progressOf, occurrenceKeys, weightShort, useTranslation, type Exercise,
  groupColorIndex, restLabel, formatInstant, formatNumber, leftOpenEnd,
} from '@lyftr/shared'
import { SHEET_ANIM_MS } from '../ui/Sheet'
import { AppText, ConfirmSheet, Field, Menu, Sheet, SheetHead, type MenuItem, Toast } from '../ui'
import { SheetPill } from '../ui/SheetPill'
import { Sky } from '../ui/Sky'
import { SetOptionsSheet, setOrdinalLabel } from './SetOptionsSheet'
import { RestSheet } from './gym/RestSheet'
import { RestStrip } from './gym/RestStrip'
import { pairLive } from '../../lib/pairLiveSession'
import { UnitAsk } from '../settings/UnitQuestion'
import { TapGuard } from './TapGuard'
import { ExercisePicker } from './ExercisePicker'
import { GymExercisesSheet, type ExercisesSheetMode } from './GymExercisesSheet'
import { ElapsedClock } from './GymProgress'
import { SwapExercisePicker } from './SwapExercisePicker'
import { LookFirst } from './gym/LookFirst'
import { MainButton } from './gym/MainButton'
import { HollowPlate } from './gym/SetPlate'
import { ExercisePage, type ListRequests } from './gym/ExercisePage'
import { GymFrame } from './GymFrame'
import { WEB_BUTTON, interactive } from '../ui/interaction'
import { swallowEscapeKeyup } from '../ui/overlay'
import { useBests, useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { finishConfirmCopy } from '../../lib/finishConfirm'
import { finishWorkout } from '../../lib/finishWorkout'
import { useFinished } from '../../lib/finished'
import { leaveFinishedWorkout } from '../../lib/leaveFinishedWorkout'
import { sessionFinishLine } from './finishSummaryLine'
import { newSessionExercise } from '../../lib/sessionExercise'
import { useWorkoutOutcome } from '../../lib/workoutOutcome'
import { useTheme } from '../../theme/useTheme'
import { groupOf, nextSupersetTarget, nextOpenExercise, cursorSet, roundRest } from '@lyftr/shared'
import { muscleLabel } from '../../utils/exerciseUtils'
import { SupersetSheet, useGroupColors } from './superset'
import { useClockStart, useLookFirst } from '../../lib/useLookFirst'
import { useDisplayUnit } from '../../lib/useUnitKnown'
import { PadContext, PadFoot, putAway } from '../ui/Pad'
import { SupersetLine } from './gym/SupersetLine'
import { useGymPad } from './gym/useGymPad'

const supersetInfo = (rows: { superset_group?: number | null }[], i: number) => {
  const g = groupOf(rows, i)
  return g ? { letter: g.letter, position: i - g.start + 1, total: g.end - g.start + 1 } : undefined
}

const web = Platform.OS === 'web'
const UNSEEN = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 } as const

// react-native-web never fires onEndEditing, so on web the note saves on blur (Enter blurs a
// single-line field). Escape puts back what was saved, as the Vite page did, and is kept from
// the dialog, which would otherwise minimize on the same key.
const webNotes = (exIdx: number, notes: string, onSave: (i: number, v: string) => void, onDraft: (text: string) => void) => ({
  // Enter saves; Shift+Enter is a new line.
  blurOnSubmit: true,
  // The web only holds back the new line when there is something to submit to.
  onSubmitEditing: () => {},
  onBlur: (e: { nativeEvent: { text: string } }) => onSave(exIdx, e.nativeEvent.text),
  onKeyPress: (e: { nativeEvent: { key: string }; target: unknown }) => {
    if (e.nativeEvent.key !== 'Escape') return
    swallowEscapeKeyup()
    const input = e.target as { value: string; blur: () => void }
    input.value = notes
    onDraft(notes)
    input.blur()
  },
}) as object

// The full-screen workout: the plate, one set at a time, or every set as a list, with the same top
// line, rest strip and main button. Side by side on a wide window.
function ExerciseNotes({ exIdx, notes, onSave, onDraft }: { exIdx: number; notes: string; onSave: (i: number, v: string) => void; onDraft: (text: string) => void }) {
  const { t } = useTranslation()
  const field = useRef<TextInputInstance>(null)
  // Once the sheet has arrived: an iPhone gives no keyboard to a field still on its way in.
  useEffect(() => {
    const timer = setTimeout(() => field.current?.focus(), SHEET_ANIM_MS)
    return () => clearTimeout(timer)
  }, [])
  return (
    <Field
      ref={field}
      multiline
      accessibilityLabel={t('gym.plate.note')}
      defaultValue={notes}
      onChangeText={onDraft}
      onEndEditing={(e) => onSave(exIdx, e.nativeEvent.text)}
      {...(web ? webNotes(exIdx, notes, onSave, onDraft) : {})}
      placeholder={t('workouts.active.notes.placeholderMobile')}
    />
  )
}


export function GymModeWorkout() {
  // Also re-renders on a language switch for the labels read from the catalog.
  const { t } = useTranslation()
  const session = useWorkoutSession((s) => s.session)
  const minimizeGym = useWorkoutSession((s) => s.minimizeGym)
  const phase = useWorkoutSession((s) => s.gymPhase)
  const activeIdx = useWorkoutSession((s) => s.gymExIdx)
  const activeSetIdx = useWorkoutSession((s) => s.gymSetIdx)
  const setGymState = useWorkoutSession((s) => s.setGymState)
  const removeSet = useWorkoutSession((s) => s.removeSet)
  const addSet = useWorkoutSession((s) => s.addSet)
  const setWarmup = useWorkoutSession((s) => s.setWarmup)
  const setRpe = useWorkoutSession((s) => s.setRpe)
  const removeExercise = useWorkoutSession((s) => s.removeExercise)
  const addExercise = useWorkoutSession((s) => s.addExercise)
  const moveExercise = useWorkoutSession((s) => s.moveExercise)
  const unlinkFromNext = useWorkoutSession((s) => s.unlinkFromNext)
  const updateExerciseNotes = useWorkoutSession((s) => s.updateExerciseNotes)
  const cancelSession = useWorkoutSession((s) => s.cancelSession)
  const keepGoing = useWorkoutSession((s) => s.keepGoing)
  const setOutcome = useWorkoutOutcome((s) => s.setOutcome)
  // Subscribe to the DERIVED boolean, not the raw rest stamps. Pause/resume/adjust flip
  // restEndsAt ↔ restPausedRemainingMs but keep "a rest sheet is showing" true the whole
  // time — selecting the boolean means those transitions don't re-render this whole
  // overlay (which would re-run the muscle diagram and flash). Only start (false→true)
  // and skip/clear (true→false) re-render, which is correct.
  const restShown = useWorkoutSession((s) => s.restEndsAt != null || s.restPausedRemainingMs != null)
  const setExerciseRest = useWorkoutSession((s) => s.setExerciseRest)

  const settings = useSettingsStore((s) => s.settings)
  const setWorkoutLayout = useSettingsStore((s) => s.setWorkoutLayout)
  const { lg: wide } = useBreakpoint()
  // The one pad of the workout's numbers, on the plate and in the list.
  const pad = useGymPad()
  const look = useLookFirst()
  const clockStart = useClockStart()
  const setUp = useWorkoutSession((s) => s.setUp)
  const list = settings.workout_layout === 'list'
  const shownUnit = useDisplayUnit()
  const wUnit = weightShort(shownUnit)
  const { colors, accent } = useTheme()
  const insets = useSafeAreaInsets()
  const pathname = usePathname()
  const [confirmFinish, setConfirmFinish] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  // What was just removed, while it can still be put back.
  const [removed, setRemoved] = useState<{ n: number; name: string; undo: () => void } | null>(null)
  const [showPicker, setShowPicker] = useState(false)
  const [swapFor, setSwapFor] = useState<number | null>(null)
  // Set by the exercises sheet's Add, and acted on once the sheet has gone.
  const addAfterSheet = useRef(false)
  const [exercisesSheet, setExercisesSheet] = useState<ExercisesSheetMode | null>(null)
  // Spoken on native by announceForAccessibility; on web this text sits in a live region.
  const [announcement, setAnnouncement] = useState('')
  const [noteOpen, setNoteOpen] = useState(false)
  const [restFor, setRestFor] = useState<number | null>(null)
  // What is being typed into the note: however its sheet is left, this is what is saved.
  const noteDraft = useRef<{ exIdx: number; text: string } | null>(null)
  const [optionsFor, setOptionsFor] = useState<number | null>(null)
  // The set on the plate, told by the exercise page, for the menu that acts on it.
  const [shownIdx, setShownIdx] = useState(0)
  // The exercise on the plate: the next one already, once this one is finished.
  const [faceIdx, setFaceIdx] = useState(0)
  const onShown = useCallback((setIdx: number, face: number) => { setShownIdx(setIdx); setFaceIdx(face) }, [])
  const [supersetOpen, setSupersetOpen] = useState(false)
  // On web, a jump unmounts the control focus would go back to, so focus is put on its
  // counterpart instead of falling to the page.
  const switcherRef = useRef<PressableInstance>(null)
  const pendingFocus = useRef<typeof switcherRef | null>(null)

  // A jump lands on the exercise's first set still to do, not on set 1 when that is logged.
  // In a superset it lands on the group's first step still to do, which can be another member.
  const openExercise = (i: number) => {
    const rows = session?.exercises ?? []
    const to = groupOf(rows, i) ? nextSupersetTarget(rows, i, -1) : null
    if (to) setGymState('exercise', to.exIdx, to.setIdx)
    else setGymState('exercise', i, cursorSet(rows[i]?.sets ?? []))
  }
  const announce = (message: string) => {
    setAnnouncement(message)
    AccessibilityInfo.announceForAccessibility(message)
  }

  useEffect(() => {
    const target = pendingFocus.current
    if (!web || !target || exercisesSheet) return
    pendingFocus.current = null
    // The switcher's comes after the sheet has finished closing, so the sheet's own focus
    // restore cannot undo it.
    setTimeout(() => target.current?.focus(), SHEET_ANIM_MS + 50)
  }, [phase, activeIdx, exercisesSheet])

  // A workout with nothing in it opens on adding something. A moment later: on web the picker has
  // to open over the workout's own dialog, not beneath it.
  useEffect(() => {
    if (useWorkoutSession.getState().session?.exercises.length !== 0) return
    const timer = setTimeout(() => setShowPicker(true), SHEET_ANIM_MS)
    return () => clearTimeout(timer)
  }, [])

  // What was best before today, for the moment of a new one. Silent when it does not come.
  useEffect(() => { void useBests.getState().sync() }, [])

  // Clamp a stale activeIdx that points past the list (e.g. after removing the last
  // exercise) HERE in an effect — never during render. Correcting store state inside the
  // render body throws "state update in render" and can spin a reload loop.
  useEffect(() => {
    const len = session?.exercises.length ?? 0
    if (len > 0 && activeIdx >= len) setGymState(phase, len - 1, 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIdx, session?.exercises.length])

  // A workout left open is offered the end it had, as read when Finish was pressed.
  const [leftOpen, setLeftOpen] = useState<number | null>(null)
  const [untilNow, setUntilNow] = useState(false)
  const endedAt = leftOpen != null && !untilNow ? leftOpen : undefined
  const endedRef = useRef(endedAt)
  endedRef.current = endedAt

  // The sheet stays OPEN when this fails. The session is intact and the server may
  // be reachable again in a moment, so the retry belongs under the finger that just
  // tapped Finish - the alternative, dismissing to a banner at the top of a scrolled
  // list, is what #145 felt like from the user's seat.
  const finish = useAsyncAction(async () => {
    const result = await finishWorkout(endedRef.current)
    if (result === 'saved') haptic.success()
    else haptic.tap()
    minimizeGym()
    leaveFinishedWorkout()
  }, t('workouts.active.saveFailed'))

  // Saved, and its finish page is on its way over this one.
  const over = useFinished((s) => s.finish !== null)

  if (!session) return null

  const { done: completedSets, total: totalSets } = sessionProgress(session.exercises)
  const allDone = completedSets === totalSets && totalSets > 0
  const ticked = session.exercises.reduce((n, ex) => n + ex.sets.filter((s) => s.completed).length, 0)
  const finishCopy = finishConfirmCopy(t, completedSets, totalSets, ticked, sessionTitle(session))
  // Asked only when sets are open. With all done it saves at the tap; the sheet shows it saving, and
  // stays with the reason if that fails.
  const requestFinish = () => {
    const end = leftOpenEnd(session, settings)
    setLeftOpen(end)
    setUntilNow(false)
    // A save that starts below runs before the next render: it must not see the last end offered.
    endedRef.current = end ?? undefined
    setConfirmFinish(true)
    // Its end is for the person to see first.
    if (allDone && end == null && !finish.busy) void finish.run()
  }
  const minutesTo = (at: number) => formatNumber(Math.round((at - Date.parse(session.started_at)) / 60_000), { decimals: 0, grouped: true })


  const handleMinimize = () => {
    minimizeGym()
    // Back to where one came from (docs/guides/tabs.md); an address opened by itself has only the list.
    if (pathname !== '/workouts/active') return
    if (router.canGoBack()) router.back()
    else router.replace('/workouts')
  }

  // At once, with Undo: no question first.
  const removeAt = (i: number) => {
    const name = shortExerciseName(session.exercises[i]?.exercise.name ?? '')
    const undo = removeExercise(i)
    if (!undo) return
    setGymState('exercise', Math.max(0, Math.min(i < activeIdx ? activeIdx - 1 : activeIdx, session.exercises.length - 2)), 0)
    setRemoved((was) => ({ n: (was?.n ?? 0) + 1, name, undo: () => { undo(); openAt(i) } }))
    announce(t('gym.list.removed', { name }))
  }
  const openAt = (i: number) => {
    const rows = useWorkoutSession.getState().session?.exercises ?? []
    setGymState('exercise', i, cursorSet(rows[i]?.sets ?? []))
  }
  const notice = removed ? (
    <Toast
      key={removed.n}
      title={t('gym.list.removed', { name: removed.name })}
      action={{ label: t('gym.plate.undo'), onPress: removed.undo }}
      onDismiss={() => setRemoved(null)}
    />
  ) : null

  const addSeveral = (exercises: Exercise[]) => {
    const first = useWorkoutSession.getState().session!.exercises.length
    for (const exercise of exercises) addExercise(newSessionExercise(exercise))
    // On the first of them: they are done in this order.
    setGymState('exercise', first, 0)
    setShowPicker(false)
  }

  const addExerciseFromPicker = (exercise: Exercise) => {
    addExercise(newSessionExercise(exercise))
    // Read afresh: a created exercise arrives here from another page.
    setGymState('exercise', useWorkoutSession.getState().session!.exercises.length - 1, 0)
    setShowPicker(false)
  }

  // Render FUNCTIONS, not nested components. A component defined inside the render body
  // gets a fresh function identity every render, so React unmounts+remounts its whole
  // subtree each time (reloading images + the muscle diagram). Called as plain functions,
  // their returned elements reconcile by real type (SafeAreaView/View) — no remount.
  const overlay = (children: React.ReactNode) => (
    // Back and Escape put How to away first.
    <GymFrame onClose={() => {
      // The pad goes first, then How to.
      if (pad.store.getState().at != null) putAway(pad)
      else if (phase === 'exercise-info') setGymState('exercise', activeIdx, activeSetIdx)
      else handleMinimize()
    }}>
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1 }} className="bg-surface-base">
      {/* The page's heading for a screen reader and the browser; to the eye the plate says where one is. */}
      {web ? <Text role="heading" aria-level={1} style={UNSEEN}>{sessionTitle(session)}</Text> : null}
      {children}
      {/* There from the start: a region that arrives with its words is not read out. */}
      {web ? (
        <Text role="status" aria-live="polite" testID="gym-announcement" style={UNSEEN}>{announcement}</Text>
      ) : null}
      {look ? null : <UnitAsk />}
      <TapGuard />
      <ConfirmSheet
        open={confirmFinish}
        icon={finishCopy.nothingToSave ? Trash2 : Flag}
        destructive={finishCopy.nothingToSave}
        title={finishCopy.title}
        summary={confirmFinish && allDone ? sessionFinishLine(t, session, shownUnit, endedAt) || undefined : undefined}
        message={finish.error && allDone ? '' : finishCopy.message}
        confirmLabel={finish.error ? t('common.tryAgain') : finishCopy.confirmLabel} busyLabel={t('common.saving')} cancelLabel={t('workouts.active.keepGoing')} busy={finish.busy || over}
        error={finish.error}
        onConfirm={() => {
          if (finishCopy.nothingToSave) { setOutcome({ kind: 'discarded', session }); cancelSession(); handleMinimize() } else void finish.run()
        }} onCancel={() => {
          // Going on: the end a left-open workout was offered is not its end any more.
          if (leftOpen != null && !finish.error) keepGoing()
          setConfirmFinish(false); finish.reset()
        }}
      >
        {confirmFinish && leftOpen != null && !finishCopy.nothingToSave ? (
          <View testID="finish-left-open" className="items-start gap-2">
            <AppText variant="body">
              {untilNow ? t('workouts.active.leftOpen.counting', { minutes: minutesTo(Date.now()) })
                : t('workouts.active.leftOpen.ended', { time: formatInstant(new Date(leftOpen).toISOString()), minutes: minutesTo(leftOpen) })}
            </AppText>
            <SheetPill
              label={untilNow ? t('workouts.active.leftOpen.stop', { time: formatInstant(new Date(leftOpen).toISOString()) }) : t('workouts.active.leftOpen.countNow')}
              onPress={() => { if (!finish.busy) setUntilNow((v) => !v) }}
            />
          </View>
        ) : null}
      </ConfirmSheet>
      <ConfirmSheet
        open={confirmCancel}
        icon={Trash2} destructive
        title={t('gym.discard.title')}
        message={ticked ? t('gym.discard.message', { count: ticked }) : t('gym.discard.nothing')}
        confirmLabel={t('gym.discard.confirm')} cancelLabel={t('workouts.active.keepGoing')}
        onConfirm={() => { setOutcome({ kind: 'discarded', session }); cancelSession(); handleMinimize() }}
        onCancel={() => setConfirmCancel(false)}
      />
      {showPicker ? (
        <ExercisePicker
          place={session.client_id}
          duringWorkout
          selectedIds={session.exercises.map((e) => e.exercise_id)}
          onSelect={addExerciseFromPicker}
          onSelectMany={addSeveral}
          howToAction={t('gym.plate.addExercise')}
          onClose={() => setShowPicker(false)}
        />
      ) : null}
      <GymExercisesSheet
        open={exercisesSheet}
        exercises={session.exercises.map((e, i) => ({
          name: e.exercise.name, ...progressOf(e.sets), finished: exerciseDone(e.sets),
          superset: supersetInfo(session.exercises, i),
          exercise: e.exercise, imageUrl: e.exercise.image_url, photo: { exerciseId: e.exercise_id, photoId: e.exercise.photo_id }, colorIndex: groupColorIndex(session.exercises, i),
        }))}
        rowKeys={occurrenceKeys(session.exercises.map((e) => e.exercise_id))}
        current={activeIdx}
        onJump={(i) => { pendingFocus.current = switcherRef; setExercisesSheet(null); if (i !== activeIdx) openExercise(i) }}
        onMove={moveExercise}
        onClose={() => setExercisesSheet(null)}
        onAdd={() => { addAfterSheet.current = true; setExercisesSheet(null) }}
        onClosed={() => { if (addAfterSheet.current) { addAfterSheet.current = false; setShowPicker(true) } }}
      />
      {swapFor != null ? <SwapExercisePicker exIdx={swapFor} onClose={() => setSwapFor(null)} /> : null}
      <SupersetSheet
        visible={supersetOpen}
        currentName={session.exercises[activeIdx]?.exercise.name ?? ''}
        currentIndex={activeIdx}
        candidates={pairCandidates}
        restLabel={restLabel(session.exercises[activeIdx]?.rest_seconds ?? settings.rest_seconds_default ?? 90)}
        onCreate={pairExercise}
        onClose={() => setSupersetOpen(false)}
      />
    </SafeAreaView>
    </GymFrame>
  )

  // Whole-workout actions: a dropdown on web, an action sheet on a phone (Menu / Menu.web).
  // Minimize is the ⌄ beside it, not an item here. Discard still asks first.
  const ex = session.exercises[activeIdx]
  const activeGroup = groupOf(session.exercises, activeIdx)
  const pairCandidates = session.exercises.flatMap((e, index) =>
    index === activeIdx || (activeGroup && index >= activeGroup.start && index <= activeGroup.end)
      ? []
      : [{ index, name: e.exercise.name, muscle: muscleLabel(e.exercise.muscle_group), exercise: e.exercise, imageUrl: e.exercise.image_url, photo: { exerciseId: e.exercise_id, photoId: e.exercise.photo_id } }])

  const pairExercise = (partner: number) => {
    const rows = session.exercises
    setSupersetOpen(false)
    if (!pairLive(activeIdx, partner).length && groupOf(useWorkoutSession.getState().session!.exercises, activeIdx) == null) return
    announce(t('workouts.superset.linkedA11y', { a: shortExerciseName(rows[activeIdx].exercise.name), b: shortExerciseName(rows[partner].exercise.name) }))
  }

  // Taking one member out: split after it, and before it when it is not the first.
  const removeFromSuperset = (i: number) => {
    const group = groupOf(session.exercises, i)
    if (!group) return
    const names = { a: shortExerciseName(session.exercises[i].exercise.name), b: shortExerciseName(session.exercises[i + 1]?.exercise.name ?? session.exercises[i - 1]?.exercise.name ?? '') }
    if (i < group.end) unlinkFromNext(i)
    if (i > group.start) unlinkFromNext(i - 1)
    announce(t('workouts.superset.unlinkedA11y', names))
  }
  const closeNote = () => {
    const draft = noteDraft.current
    noteDraft.current = null
    if (draft) updateExerciseNotes(draft.exIdx, draft.text)
    Keyboard.dismiss()
    setNoteOpen(false)
  }
  // The exercise whose rest follows the set on screen: in a superset, the round's last member.
  const openRest = () => setRestFor(roundRest(session.exercises, activeIdx, Math.max(0, shownIdx)).sourceExIdx)
  // The list's rows ask about their own exercise, which becomes the one the button is about.
  const at = (i: number, setIdx?: number) => setGymState('exercise', i, setIdx ?? cursorSet(session.exercises[i]?.sets ?? []))
  // An exercise's own rows, the same by its name on the plate and on its line in the list. One that
  // is not on the plate is brought there first: the sheets they open are about that one.
  const exerciseItems = (i: number): MenuItem[] => {
    const item = session.exercises[i]
    if (!item) return []
    const group = groupOf(session.exercises, i)
    const take = () => { if (i !== activeIdx) openAt(i) }
    return [
      ...(item.sets.some((s) => !s.completed) ? [{ label: t('workouts.swap.action'), icon: Repeat, onSelect: () => { take(); setSwapFor(i) } }] : []),
      { label: t('gym.plate.note'), icon: StickyNote, onSelect: () => { take(); setNoteOpen(true) } },
      { label: t('workouts.howTo.restLength'), icon: Timer, onSelect: () => { take(); setRestFor(roundRest(session.exercises, i, i === activeIdx ? Math.max(0, shownIdx) : 0).sourceExIdx) } },
      ...(group
        ? [{ label: t('workouts.superset.menuRemove', { letter: group.letter }), icon: Unlink2, onSelect: () => removeFromSuperset(i) }]
        : session.exercises.length > 1
          ? [{ label: t('workouts.superset.menuPair'), icon: Link2, onSelect: () => { take(); setSupersetOpen(true) } }]
          : []),
      // The bin is for the whole workout only.
      { label: t('gym.removeExercise'), icon: Minus, onSelect: () => removeAt(i) },
    ]
  }
  const requests: ListRequests = {
    onOptions: (i, setIdx) => { at(i, setIdx); setOptionsFor(setIdx) },
    menu: exerciseItems,
    onHowTo: (i) => { at(i); setGymState('exercise-info', i, useWorkoutSession.getState().gymSetIdx) },
    onOpen: (i) => at(i),
    onAddSet: (i) => { haptic.tap(); addSet(i) },
    onRemoveSet: (i, setIdx) => {
      haptic.tap()
      announce(t('gym.set.removed', { set: setOrdinalLabel(t, setOrdinals(session.exercises[i].sets)[setIdx]) }))
      removeSet(i, setIdx)
    },
    onNote: (i) => { at(i); setNoteOpen(true) },
    onAddExercise: () => setShowPicker(true),
  }
  const resting = restFor == null ? undefined : session.exercises[restFor]

  const some = session.exercises.length > 0
  // The menu is about the lift in front.
  const face = session.exercises[faceIdx] ? faceIdx : activeIdx
  const openSwitcher = () => setExercisesSheet('list')
  // The list has a menu on each exercise and Add under them: up there only the rest of the workout's.
  const listOnly = list && !wide
  const workoutItems: MenuItem[] = [
    ...(listOnly || !some ? [] : [{ label: t('gym.menu.addExercise'), icon: Plus, separated: true, onSelect: () => setShowPicker(true) }]),
    ...(session.exercises.length > 1
      ? [{ label: t('workouts.reorder.title'), icon: ArrowUpDown, onSelect: () => setExercisesSheet('reorder') }]
      : []),
    { label: t('gym.discardWorkout'), icon: Trash2, destructive: true, separated: true, onSelect: () => setConfirmCancel(true) },
  ]
  // The open set on the plate: its warm-up, effort and removal. A done one has its own row under it.
  const openSet = !listOnly && face === activeIdx && ex && !ex.sets[shownIdx]?.completed ? ex.sets[shownIdx] : undefined
  const setItems: MenuItem[] = openSet ? [
    { label: openSet.is_warmup ? t('gym.menu.warmupOff') : t('gym.menu.warmupOn'), icon: Flame, onSelect: () => { haptic.select(); setWarmup(activeIdx, shownIdx, !openSet.is_warmup) } },
    { label: openSet.rpe ? `${t('gym.menu.effort')} ${openSet.rpe}` : t('gym.menu.effort'), icon: Gauge, onSelect: () => setOptionsFor(shownIdx) },
    ...(ex.sets.length > 1
      ? [{ label: t('workouts.form.removeSet'), icon: Minus, onSelect: () => { haptic.tap(); announce(t('gym.set.removed', { set: setOrdinalLabel(t, setOrdinals(ex.sets)[shownIdx]) })); removeSet(activeIdx, shownIdx) } }]
      : []),
  ] : []
  const [first, ...others] = listOnly ? [] : exerciseItems(face)
  const menuItems = [...setItems, ...(first ? [{ ...first, separated: setItems.length > 0 }] : []), ...others, ...workoutItems]
  const setProgress = t('workouts.active.setProgress', { done: completedSets, total: totalSets })
  const switchView = () => {
    // How to is about the plate's lift: it does not lie over the list.
    if (phase === 'exercise-info') setGymState('exercise', activeIdx, activeSetIdx)
    void setWorkoutLayout(list ? 'gym' : 'list')
  }
  const moreMenu = (
    <Menu
      label={t('gym.menu.more')}
      title={t('gym.workout')}
      subtitle={session.name ? t('gym.menu.subtitle', { name: sessionTitle(session), sets: setProgress }) : setProgress}
      items={menuItems}
      className="h-11 w-11 items-center justify-center rounded-xl active:bg-surface-muted"
    >
      <Dots size={23} color={colors.txSecondary} strokeWidth={2.1} />
    </Menu>
  )

  // One line of whole-workout things: minimize, the clock and Finish. The menu stands by the exercise's
  // name; the list and an empty workout have no name over them, so there it is up here.
  const lineBar = (
    <View className="flex-shrink-0 flex-row items-center gap-1 px-2.5 py-1">
      <Pressable onPress={handleMinimize} accessibilityRole="button" accessibilityLabel={t('gym.minimize')} className={`h-11 w-11 items-center justify-center rounded-xl active:bg-surface-muted ${interactive('hover:bg-surface-muted')}`}>
        <Minimise size={23} color={colors.txPrimary} strokeWidth={2.1} />
      </Pressable>
      {look
        ? <Text testID="look-count" numberOfLines={1} maxFontSizeMultiplier={1.4} className="min-w-0 flex-1 font-sans-bold text-base text-tx-secondary">{t('workouts.active.exerciseOf', { current: activeIdx + 1, total: session.exercises.length })}</Text>
        : <ElapsedClock pad={pad} startedAt={clockStart ?? session.started_at} />}
      {!some || listOnly ? moreMenu : null}
      <Pressable onPress={requestFinish} accessibilityRole={WEB_BUTTON} accessibilityLabel={t('workouts.active.finish')} className={`min-h-11 min-w-11 items-center justify-center rounded-xl px-2 active:opacity-60 ${interactive('hover:opacity-70')}`}>
        <Text maxFontSizeMultiplier={1.6} className="font-sans-bold text-base" style={{ color: accent }}>{t('workouts.active.finish')}</Text>
      </Pressable>
    </View>
  )


  if (!some) {
    return overlay(
      <>
        <Sky />
        {lineBar}
        <View className="flex-1 px-5"><HollowPlate title={t('workouts.active.empty.title')} /></View>
        <View>{notice}</View>
        <View className="px-5" style={{ paddingBottom: insets.bottom + 16 }}>
          <MainButton label={t('workouts.active.addExercise')} small={false} onPress={() => setShowPicker(true)} />
        </View>
      </>,
    )
  }

  // A stale/out-of-range index just renders nothing for one frame; the clamp effect
  // above fixes activeIdx (no store writes during render).
  if (!ex) return null

  if (look) {
    return overlay(
      <>
        <Sky />
        {lineBar}
        <LookFirst
          exercise={ex.exercise}
          onReady={() => { haptic.commit(); setUp(ex.exercise_id) }}
          onSwap={() => setSwapFor(activeIdx)}
          superset={groupOf(session.exercises, activeIdx) ? <SupersetLine rows={session.exercises} exIdx={activeIdx} onOpen={(i) => { haptic.select(); openAt(i) }} /> : null}
          rest={restShown ? <RestStrip small next={0} overWords="" announce={announce} /> : null}
        />
        <View>{notice}</View>
      </>,
    )
  }

  // ── Exercise sets ─────────────────────────────────────────

  return overlay(
    <>
      <Sky />
      <PadContext.Provider value={pad}>
      <ExercisePage
        pad={pad}
        list={list}
        wide={wide}
        requests={requests}
        notice={notice}
        header={lineBar}
        menu={moreMenu}
        onView={wide ? undefined : switchView}
        switcherRef={switcherRef}
        onSwitcher={openSwitcher}
        onFinish={requestFinish}
        onRestLength={openRest}
        onNote={() => setNoteOpen(true)}
        onSetOptions={setOptionsFor}
        onShown={onShown}
        announce={announce}
      />
      </PadContext.Provider>
      <RestSheet
        open={!!resting}
        name={shortExerciseName(resting?.exercise.name ?? '')}
        value={resting?.rest_seconds ?? settings.rest_seconds_default ?? 90}
        onChange={(seconds) => setExerciseRest(restFor!, seconds)}
        onClose={() => setRestFor(null)}
      />
      <Sheet open={noteOpen} onClose={closeNote} labelledBy="gym-note" width="sm">
        <SheetHead title={t('gym.plate.note')} titleId="gym-note" />
        <View className="px-6 pb-2">
          <ExerciseNotes key={activeIdx} exIdx={activeIdx} notes={ex.notes} onSave={updateExerciseNotes} onDraft={(text) => { noteDraft.current = { exIdx: activeIdx, text } }} />
        </View>
        <PadFoot title={t('common.save')} onPress={closeNote} />
      </Sheet>
      {/* There from the start: it has to outlive its own closing to do the removal. */}
      <SetOptionsSheet
        open={optionsFor != null}
        onClose={() => setOptionsFor(null)}
        setLabel={ex.sets[optionsFor ?? shownIdx] ? setOrdinalLabel(t, setOrdinals(ex.sets)[optionsFor ?? shownIdx]) : ''}
        exerciseName={shortExerciseName(ex.exercise.name)}
        isWarmup={!!ex.sets[optionsFor ?? shownIdx]?.is_warmup}
        rpe={ex.sets[optionsFor ?? shownIdx]?.rpe}
        onWarmupChange={(on) => setWarmup(activeIdx, optionsFor ?? shownIdx, on)}
        onRpeChange={(v) => setRpe(activeIdx, optionsFor ?? shownIdx, v)}
        onRemove={ex.sets.length > 1 && optionsFor != null ? () => removeSet(activeIdx, optionsFor) : undefined}
      />
    </>,
  )
}
