import { useEffect, useRef, useState, type Ref } from 'react'
import { AccessibilityInfo, Image, Keyboard, Platform, Pressable, ScrollView, Text, TextInput, View, type PressableInstance } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { haptic } from '../../lib/haptics'
import { router, usePathname } from 'expo-router'
import {
  ArrowUpDown, Check, CheckCircle2, ChevronDown, Dumbbell, Ellipsis, Flag, Layers,
  LayoutList, Link2, List, MoreVertical, Play, StickyNote, Plus, Repeat, Timer, Trash2, Unlink2,
} from '../ui/icons'
import {
  useAsyncAction, exerciseDone, sessionProgress, sessionTitle, setOrdinals, setProgress as progressOf, displayWeight, exerciseFractions, occurrenceKeys, weightShort, useTranslation, type Exercise,
  formatTarget, planTarget, setInputs, trackingTypeOf,
  exerciseSteps, currentRound, groupColorIndex, pairWith, remapIndex, restLabel, totalRounds,
} from '@lyftr/shared'
import { SHEET_ANIM_MS } from '../ui/Sheet'
import { AppText, CollapsibleChips, ConfirmSheet, Menu, KeyboardDoneAccessory, Sheet, SheetButton, type MenuItem } from '../ui'
import { Sky } from '../ui/Sky'
import { SetOptionsSheet, setOrdinalLabel } from './SetOptionsSheet'
import { RestPicker } from './RestPicker'
import { UnitAsk } from '../settings/UnitQuestion'
import { InstructionSteps } from './InstructionSteps'
import { ExerciseMotion } from './ExerciseMotion'
import { ExercisePicker } from './ExercisePicker'
import { GymExercisesSheet, type ExercisesSheetMode } from './GymExercisesSheet'
import { ElapsedClock, ProgressSegments } from './GymProgress'
import { MuscleDiagram } from './MuscleDiagram'
import { ExercisePage } from './gym/ExercisePage'
import { RestTimerBanner } from './RestTimerBanner'
import { GymFrame } from './GymFrame'
import { WEB_BUTTON, interactive } from '../ui/interaction'
import { swallowEscapeKeyup } from '../ui/overlay'
import { useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { finishConfirmCopy } from '../../lib/finishConfirm'
import { finishWorkout } from '../../lib/finishWorkout'
import { leaveFinishedWorkout } from '../../lib/leaveFinishedWorkout'
import { sessionFinishLine } from './finishSummaryLine'
import { newSessionExercise } from '../../lib/sessionExercise'
import { useWorkoutOutcome } from '../../lib/workoutOutcome'
import { useTheme } from '../../theme/useTheme'
import { groupOf, nextIncompleteSet, nextSupersetTarget, numericRange } from '@lyftr/shared'
import { muscleLabel, equipmentLabel, categoryLabel } from '../../utils/exerciseUtils'
import { MuscleBadge } from './MuscleBadge'
import { SupersetMarker } from './SupersetMarker'
import { SupersetSheet, useGroupColors } from './superset'
import { useDisplayUnit } from '../../lib/useUnitKnown'

const supersetInfo = (rows: { superset_group?: number | null }[], i: number) => {
  const g = groupOf(rows, i)
  return g ? { letter: g.letter, position: i - g.start + 1, total: g.end - g.start + 1 } : undefined
}

const web = Platform.OS === 'web'

// The exercise gym mode opens on: the first one with a set still to do, else the first.
export const firstOpenExercise = (rows: { sets: { completed?: boolean }[] }[]) => {
  const i = rows.findIndex((r) => !exerciseDone(r.sets))
  return i < 0 ? 0 : i
}

// react-native-web never fires onEndEditing, so on web the note saves on blur (Enter blurs a
// single-line field). Escape puts back what was saved, as the Vite page did, and is kept from
// the dialog, which would otherwise minimize on the same key.
const webNotes = (exIdx: number, notes: string, onSave: (i: number, v: string) => void) => ({
  onBlur: (e: { nativeEvent: { text: string } }) => onSave(exIdx, e.nativeEvent.text),
  onKeyPress: (e: { nativeEvent: { key: string }; target: unknown }) => {
    if (e.nativeEvent.key !== 'Escape') return
    swallowEscapeKeyup()
    const input = e.target as { value: string; blur: () => void }
    input.value = notes
    input.blur()
  },
}) as object

// Port of web/pages/GymModeWorkout.tsx — full-screen 3-phase FSM overlay
// (overview → exercise-info → exercise). Mounted at the ROOT layout when a session
// exists, the layout pref is 'gym', and gymOpen is true (mirrors web's Layout).
function ExerciseNotes({ exIdx, notes, onSave }: { exIdx: number; notes: string; onSave: (i: number, v: string) => void }) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <TextInput
      defaultValue={notes}
      onEndEditing={(e) => onSave(exIdx, e.nativeEvent.text)}
      {...(web ? webNotes(exIdx, notes, onSave) : {})}
      placeholder={t('workouts.active.notes.placeholderMobile')}
      placeholderTextColor={colors.txMuted}
      className="min-h-11 font-sans text-xs text-tx-secondary"
    />
  )
}


function SupersetPill({ letter, round, total, colorIndex }: { letter: string; round: number; total: number; colorIndex: number }) {
  const { t } = useTranslation()
  const c = useGroupColors(colorIndex)
  return (
    <View testID="gym-superset-pill" className="h-9 flex-row items-center gap-2 self-center rounded-full px-3.5" style={{ backgroundColor: c.tint, borderWidth: 1, borderColor: c.border }}>
      <Repeat size={16} color={c.ink} />
      <Text className="font-sans-bold text-[13px]" style={{ color: c.ink }}>{t('gym.superset.pill', { letter, n: Math.min(round + 1, total), total })}</Text>
    </View>
  )
}

// The exercise's name is the way to the others: the whole block (name, ▾, position and meta)
// opens the exercises sheet, so the name is shown once and is never cut to fit a chip.
function ExerciseSwitcher({ name, current, total, title, details, superset, onPress, children, ref }: {
  name: string
  /** 1-based position of this exercise. */
  current: number
  total: number
  /** The info phase's larger title rather than the set screen's heading. */
  title?: boolean
  /** What the meta row says, for the accessible name: a button's name replaces its content. */
  details: string[]
  /** Set when the exercise is in a superset: read out in the accessible name; the pill shows it. */
  superset?: { letter: string; position: number; total: number }
  onPress: () => void
  children: React.ReactNode
  ref?: Ref<PressableInstance>
}) {
  const { t } = useTranslation()
  const { colors, accent } = useTheme()
  return (
    <Pressable
      ref={ref}
      testID="gym-exercise-switcher"
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[t('gym.exercises.switcher', { current, total, name }), ...(superset ? [t('workouts.superset.position', superset)] : []), ...details].join(', ')}
      className={`min-w-0 flex-shrink rounded-xl px-2 py-1.5 active:bg-surface-muted ${interactive('hover:bg-surface-muted')}`}
    >
      <View className="flex-row items-center gap-2">
        <AppText variant={title ? 'title' : 'heading'} numberOfLines={1} className="min-w-0 flex-shrink">{name}</AppText>
        <View className="h-6 w-6 flex-shrink-0 items-center justify-center rounded-lg border border-surface-border bg-surface-muted">
          <ChevronDown size={14} color={colors.txMuted} />
        </View>
      </View>
      <View className={`${title ? 'mt-2' : 'mt-1'} flex-row flex-wrap items-center gap-2`}>
        <Text className="font-sans-bold text-xs" style={{ color: accent, fontVariant: ['tabular-nums'] }}>{`${current}/${total}`}</Text>
        {children}
      </View>
    </Pressable>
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
  const setWarmup = useWorkoutSession((s) => s.setWarmup)
  const setRpe = useWorkoutSession((s) => s.setRpe)
  const removeExercise = useWorkoutSession((s) => s.removeExercise)
  const addExercise = useWorkoutSession((s) => s.addExercise)
  const moveExercise = useWorkoutSession((s) => s.moveExercise)
  const unlinkFromNext = useWorkoutSession((s) => s.unlinkFromNext)
  const updateExerciseNotes = useWorkoutSession((s) => s.updateExerciseNotes)
  const cancelSession = useWorkoutSession((s) => s.cancelSession)
  const setOutcome = useWorkoutOutcome((s) => s.setOutcome)
  // Subscribe to the DERIVED boolean, not the raw rest stamps. Pause/resume/adjust flip
  // restEndsAt ↔ restPausedRemainingMs but keep "a rest sheet is showing" true the whole
  // time — selecting the boolean means those transitions don't re-render this whole
  // overlay (which would re-run the muscle diagram and flash). Only start (false→true)
  // and skip/clear (true→false) re-render, which is correct.
  const restShown = useWorkoutSession((s) => s.restEndsAt != null || s.restPausedRemainingMs != null)
  const setExerciseRest = useWorkoutSession((s) => s.setExerciseRest)

  const settings = useSettingsStore((s) => s.settings)
  const shownUnit = useDisplayUnit()
  const wUnit = weightShort(shownUnit)
  const { colors, accent } = useTheme()
  const insets = useSafeAreaInsets()
  const pathname = usePathname()
  const [imgFailed, setImgFailed] = useState(false)
  const [confirmFinish, setConfirmFinish] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [showPicker, setShowPicker] = useState(false)
  const [exercisesSheet, setExercisesSheet] = useState<ExercisesSheetMode | null>(null)
  // Spoken on native by announceForAccessibility; on web this text sits in a live region.
  const [announcement, setAnnouncement] = useState('')
  const [noteOpen, setNoteOpen] = useState(false)
  const [optionsFor, setOptionsFor] = useState<number | null>(null)
  // The set on the plate, told by the exercise page, for the menu that acts on it.
  const [shownIdx, setShownIdx] = useState(0)
  const [supersetOpen, setSupersetOpen] = useState(false)
  // On web, a jump or a phase change unmounts the control focus would go back to, so focus is
  // put on its counterpart in the new phase instead of falling to the page.
  const switcherRef = useRef<PressableInstance>(null)
  const minimizeRef = useRef<PressableInstance>(null)
  const pendingFocus = useRef<typeof switcherRef | null>(null)

  const setPhase = (p: typeof phase) => setGymState(p, activeIdx, activeSetIdx)
  const onSetActiveIdx = (i: number) => setGymState(phase, i, 0)
  // A jump lands on the exercise's first set still to do, not on set 1 when that is logged.
  // In a superset it lands on the group's first step still to do, which can be another member.
  const openExercise = (i: number) => {
    const rows = session?.exercises ?? []
    const to = groupOf(rows, i) ? nextSupersetTarget(rows, i, -1) : null
    if (to) setGymState('exercise-info', to.exIdx, to.setIdx)
    else setGymState('exercise-info', i, Math.max(0, nextIncompleteSet(rows[i]?.sets ?? [], -1)))
  }
  const announce = (message: string) => {
    setAnnouncement(message)
    AccessibilityInfo.announceForAccessibility(message)
  }

  useEffect(() => { setImgFailed(false) }, [activeIdx])

  useEffect(() => {
    const target = pendingFocus.current
    if (!web || !target || exercisesSheet) return
    pendingFocus.current = null
    // The switcher's comes after the sheet has finished closing, so the sheet's own focus
    // restore cannot undo it.
    setTimeout(() => target.current?.focus(), target === switcherRef ? SHEET_ANIM_MS + 50 : 0)
  }, [phase, activeIdx, exercisesSheet])

  // Jump to a newly added exercise
  const prevLenRef = useRef(session?.exercises.length ?? 0)
  useEffect(() => {
    const len = session?.exercises.length ?? 0
    if (len > prevLenRef.current) onSetActiveIdx(len - 1)
    prevLenRef.current = len
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.exercises.length])

  // Clamp a stale activeIdx that points past the list (e.g. after removing the last
  // exercise) HERE in an effect — never during render. Correcting store state inside the
  // render body throws "state update in render" and can spin a reload loop.
  useEffect(() => {
    const len = session?.exercises.length ?? 0
    if (len > 0 && activeIdx >= len) setGymState(phase, len - 1, 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIdx, session?.exercises.length])

  // The sheet stays OPEN when this fails. The session is intact and the server may
  // be reachable again in a moment, so the retry belongs under the finger that just
  // tapped Finish - the alternative, dismissing to a banner at the top of a scrolled
  // list, is what #145 felt like from the user's seat.
  const finish = useAsyncAction(async () => {
    const result = await finishWorkout()
    if (result === 'saved') haptic.success()
    else haptic.tap()
    minimizeGym()
    leaveFinishedWorkout()
  }, t('workouts.active.saveFailed'))

  if (!session) return null

  const { done: completedSets, total: totalSets } = sessionProgress(session.exercises)
  const allDone = completedSets === totalSets && totalSets > 0
  const finishCopy = finishConfirmCopy(t, completedSets, totalSets, session.exercises.reduce((n, ex) => n + ex.sets.filter((s) => s.completed).length, 0))


  const handleMinimize = () => {
    minimizeGym()
    // Web navigates away from /workout/active so the list UI doesn't show underneath.
    if (pathname === '/workouts/active') router.replace('/workouts')
  }

  const handleRemoveExercise = () => {
    removeExercise(activeIdx)
    const newLen = session.exercises.length - 1
    if (newLen === 0) { setPhase('overview'); return }
    onSetActiveIdx(Math.min(activeIdx, newLen - 1))
  }

  const addExerciseFromPicker = (exercise: Exercise) => {
    addExercise(newSessionExercise(exercise))
    setShowPicker(false)
  }

  // Render FUNCTIONS, not nested components. A component defined inside the render body
  // gets a fresh function identity every render, so React unmounts+remounts its whole
  // subtree each time (reloading images + the muscle diagram). Called as plain functions,
  // their returned elements reconcile by real type (SafeAreaView/View) — no remount.
  const overlay = (children: React.ReactNode) => (
    <GymFrame onClose={handleMinimize}>
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1 }} className="bg-surface-base">
      {children}
      {web && announcement ? (
        <Text role="status" aria-live="polite" testID="gym-announcement" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 }}>{announcement}</Text>
      ) : null}
      {/* Docked in-flow below every phase's bottom actions so it never covers them; owns
          the bottom safe-area inset while shown. */}
      {phase === 'exercise' ? null : <RestTimerBanner />}
      <UnitAsk />
      <ConfirmSheet
        open={confirmFinish}
        icon={finishCopy.nothingToSave ? Trash2 : Flag}
        destructive={finishCopy.nothingToSave}
        title={finishCopy.title}
        summary={confirmFinish && !finishCopy.nothingToSave ? sessionFinishLine(t, session, shownUnit) || undefined : undefined}
        message={finishCopy.message}
        confirmLabel={finishCopy.confirmLabel} busyLabel={t('common.saving')} cancelLabel={t('workouts.active.keepGoing')} busy={finish.busy}
        error={finish.error}
        onConfirm={() => {
          if (finishCopy.nothingToSave) { setOutcome({ kind: 'discarded', session }); cancelSession(); handleMinimize() } else void finish.run()
        }} onCancel={() => { setConfirmFinish(false); finish.reset() }}
      />
      <ConfirmSheet
        open={confirmCancel}
        icon={Trash2} destructive
        title={t('gym.discard.title')}
        message={t('gym.discard.message')}
        confirmLabel={t('gym.discard.confirm')} cancelLabel={t('workouts.active.keepGoing')}
        onConfirm={() => { setOutcome({ kind: 'discarded', session }); cancelSession(); handleMinimize() }}
        onCancel={() => setConfirmCancel(false)}
      />
      <ConfirmSheet
        open={confirmRemove}
        icon={Trash2} destructive
        title={t('gym.removeConfirm.title')}
        message={t('gym.removeConfirm.message', { name: session.exercises[activeIdx]?.exercise.name ?? '', count: session.exercises[activeIdx]?.sets.filter((st) => st.completed).length ?? 0 })}
        confirmLabel={t('gym.removeConfirm.confirm')} cancelLabel={t('workouts.active.keepGoing')}
        onConfirm={() => { setConfirmRemove(false); handleRemoveExercise() }}
        onCancel={() => setConfirmRemove(false)}
      />
      {showPicker ? (
        <ExercisePicker
          selectedIds={session.exercises.map((e) => e.exercise_id)}
          onSelect={addExerciseFromPicker}
          onClose={() => setShowPicker(false)}
        />
      ) : null}
      <GymExercisesSheet
        open={exercisesSheet}
        exercises={session.exercises.map((e, i) => ({
          name: e.exercise.name, ...progressOf(e.sets), finished: exerciseDone(e.sets),
          superset: supersetInfo(session.exercises, i),
          imageUrl: e.exercise.image_url, photo: { exerciseId: e.exercise_id, photoId: e.exercise.photo_id }, colorIndex: groupColorIndex(session.exercises, i),
        }))}
        rowKeys={occurrenceKeys(session.exercises.map((e) => e.exercise_id))}
        current={activeIdx}
        onJump={(i) => { pendingFocus.current = switcherRef; setExercisesSheet(null); if (i !== activeIdx) openExercise(i) }}
        onMove={moveExercise}
        onClose={() => setExercisesSheet(null)}
      />
      <SupersetSheet
        visible={supersetOpen}
        currentName={session.exercises[activeIdx]?.exercise.name ?? ''}
        currentIndex={activeIdx}
        candidates={pairCandidates}
        restLabel={restLabel(session.exercises[activeIdx]?.rest_seconds ?? settings.rest_seconds_default ?? 90)}
        onCreate={pairExercise}
        onClose={() => setSupersetOpen(false)}
      />
      {/* iOS Done bar above the numeric keyboard (the reps/weight NumberFields link it). */}
      <KeyboardDoneAccessory />
    </SafeAreaView>
    </GymFrame>
  )

  // Whole-workout actions: a dropdown on web, an action sheet on a phone (Menu / Menu.web).
  // Minimize is the ⌄ beside it, not an item here. Discard still asks first. The overview
  // already shows the list, its Add Exercise and its reorder button, so there only Discard.
  const onExerciseScreen = phase !== 'overview'
  const ex = session.exercises[activeIdx]
  const activeGroup = groupOf(session.exercises, activeIdx)
  const pairCandidates = session.exercises.flatMap((e, index) =>
    index === activeIdx || (activeGroup && index >= activeGroup.start && index <= activeGroup.end)
      ? []
      : [{ index, name: e.exercise.name, muscle: muscleLabel(e.exercise.muscle_group), imageUrl: e.exercise.image_url, photo: { exerciseId: e.exercise_id, photoId: e.exercise.photo_id } }])

  // The store has no "pair" action, so the result of pairWith is written whole and the positional
  // indices (screen, running rest) follow the row that was moved, as moveExercise does.
  const pairExercise = (partner: number) => {
    const rows = session.exercises
    const next = pairWith(rows, activeIdx, partner)
    setSupersetOpen(false)
    if (next === rows) return
    const reordered = next.some((r, k) => r.exercise !== rows[k].exercise)
    const to = partner < activeIdx ? activeIdx : activeIdx + 1
    useWorkoutSession.getState().restoreSession({ ...session, exercises: next })
    if (reordered) {
      const st = useWorkoutSession.getState()
      setGymState(st.gymPhase, remapIndex(st.gymExIdx, partner, to), st.gymSetIdx)
      if (st.restExIdx != null) useWorkoutSession.setState({ restExIdx: remapIndex(st.restExIdx, partner, to) })
    }
    announce(t('workouts.superset.linkedA11y', { a: rows[activeIdx].exercise.name, b: rows[partner].exercise.name }))
  }

  // Taking one member out: split after it, and before it when it is not the first.
  const removeFromSuperset = () => {
    if (!activeGroup) return
    const names = { a: session.exercises[activeIdx].exercise.name, b: session.exercises[activeIdx + 1]?.exercise.name ?? session.exercises[activeIdx - 1]?.exercise.name ?? '' }
    if (activeIdx < activeGroup.end) unlinkFromNext(activeIdx)
    if (activeIdx > activeGroup.start) unlinkFromNext(activeIdx - 1)
    announce(t('workouts.superset.unlinkedA11y', names))
  }
  const menuItems: MenuItem[] = [
    ...(onExerciseScreen ? [{ label: t('gym.menu.addExercise'), icon: Plus, onSelect: () => setShowPicker(true) }] : []),
    ...(onExerciseScreen && session.exercises.length > 1
      ? [{ label: t('workouts.reorder.title'), icon: ArrowUpDown, onSelect: () => setExercisesSheet('reorder') }]
      : []),
    ...(onExerciseScreen ? [{ label: t('gym.menu.allExercises'), icon: List, onSelect: () => setExercisesSheet('list') }] : []),
    ...(onExerciseScreen && activeGroup
      ? [{ label: t('workouts.superset.menuRemove', { letter: activeGroup.letter }), icon: Unlink2, onSelect: removeFromSuperset }]
      : onExerciseScreen && pairCandidates.length > 0
        ? [{ label: t('workouts.superset.menuPair'), icon: Link2, onSelect: () => setSupersetOpen(true) }]
        : []),
    // With Back gone from the exercise screens, this is the way to the overview.
    ...(phase === 'exercise' && ex
      ? [
          { label: t('gym.plate.note'), icon: StickyNote, onSelect: () => setNoteOpen(true) },
          ...(ex.sets[shownIdx] ? [{ label: t('workouts.set.options'), icon: MoreVertical, onSelect: () => setOptionsFor(shownIdx) }] : []),
          { label: t('gym.removeExercise'), icon: Trash2, onSelect: () => (ex.sets.some((s) => s.completed) ? setConfirmRemove(true) : handleRemoveExercise()) },
        ]
      : []),
    ...(onExerciseScreen
      ? [{ label: t('gym.menu.overview'), icon: LayoutList, onSelect: () => { pendingFocus.current = minimizeRef; setPhase('overview') } }]
      : []),
    { label: t('gym.discardWorkout'), icon: Trash2, destructive: true, separated: true, onSelect: () => setConfirmCancel(true) },
  ]
  const setProgress = t('workouts.active.setProgress', { done: completedSets, total: totalSets })
  const moreMenu = (
    <Menu
      label={t('gym.menu.more')}
      title={t('gym.workout')}
      subtitle={session.name ? t('gym.menu.subtitle', { name: sessionTitle(session), sets: setProgress }) : setProgress}
      items={menuItems}
      className="h-11 w-11 items-center justify-center rounded-xl active:bg-surface-muted"
    >
      <Ellipsis size={20} color={colors.txMuted} />
    </Menu>
  )

  const minimizeButton = (
    <Pressable ref={minimizeRef} onPress={handleMinimize} accessibilityRole="button" accessibilityLabel={t('gym.minimize')} className={`h-11 w-11 items-center justify-center rounded-xl active:bg-surface-muted ${interactive('hover:bg-surface-muted')}`}>
      <ChevronDown size={20} color={colors.txMuted} />
    </Pressable>
  )

  // Only whole-workout things up here: minimize, the clock over the set count, Finish and the
  // menu (kept last, at the right edge), every one a 44pt target. Where you are in the workout is the heading below it.
  const topBar = (
    <View className="flex-shrink-0">
      <View className="flex-row items-center gap-1 px-3 py-1.5">
        {minimizeButton}
        <ElapsedClock startedAt={session.started_at} done={completedSets} total={totalSets} />
        <Pressable onPress={() => setConfirmFinish(true)} accessibilityRole={WEB_BUTTON} accessibilityLabel={t('workouts.active.finish')} className={`h-11 w-11 items-center justify-center rounded-xl active:scale-95 ${allDone ? 'bg-primary' : 'active:bg-surface-muted'} ${interactive(allDone ? 'hover:bg-primary-hover' : 'hover:bg-surface-muted')}`}>
          <Check size={20} color={allDone ? '#ffffff' : colors.txMuted} />
        </Pressable>
        {moreMenu}
      </View>
      <ProgressSegments values={exerciseFractions(session.exercises)} keys={occurrenceKeys(session.exercises.map((e) => e.exercise_id))} current={activeIdx} />
    </View>
  )

  // The exercise screen has one line: its own bar of plates shows how far this exercise is.
  const lineBar = (
    <View className="flex-shrink-0 flex-row items-center gap-1 px-3 py-1">
      {minimizeButton}
      <ElapsedClock startedAt={session.started_at} done={completedSets} total={totalSets} inline />
      <Pressable onPress={() => setConfirmFinish(true)} accessibilityRole={WEB_BUTTON} accessibilityLabel={t('workouts.active.finish')} className={`min-h-11 min-w-11 items-center justify-center rounded-xl px-2 active:opacity-60 ${interactive('hover:opacity-70')}`}>
        <Text maxFontSizeMultiplier={1.6} className="font-sans-bold text-base" style={{ color: accent }}>{t('workouts.active.finish')}</Text>
      </Pressable>
      {moreMenu}
    </View>
  )

  const openSwitcher = () => setExercisesSheet('list')

  const pill = activeGroup ? (
    <SupersetPill
      letter={activeGroup.letter}
      round={currentRound(session.exercises, activeGroup.start, activeGroup.end)}
      total={totalRounds(session.exercises, activeGroup.start, activeGroup.end)}
      colorIndex={groupColorIndex(session.exercises, activeIdx)}
    />
  ) : null

  // ── Overview ──────────────────────────────────────────────
  if (phase === 'overview') {
    const muscles = [...new Set(session.exercises.map((e) => e.exercise.muscle_group))].length
    return overlay(
      <>
        <View className="flex-row items-center justify-between gap-2 border-b border-surface-border px-3 pb-3 pt-1.5">
          {minimizeButton}
          <View className="min-w-0 flex-1">
            <AppText variant="label" color="muted" className="uppercase">{t('gym.workout')}</AppText>
            <AppText variant="heading" numberOfLines={1}>{sessionTitle(session)}</AppText>
          </View>
          <View className="flex-row items-center gap-1">
            {session.exercises.length > 1 ? (
              <Pressable onPress={() => setExercisesSheet('reorder')} accessibilityRole={WEB_BUTTON} accessibilityLabel={t('workouts.reorder.title')} className={`h-11 w-11 items-center justify-center rounded-xl active:bg-surface-muted ${interactive('hover:bg-surface-muted')}`}>
                <ArrowUpDown size={18} color={colors.txMuted} />
              </Pressable>
            ) : null}
            {moreMenu}
          </View>
        </View>

        <View className="flex-row border-b border-surface-border px-5 py-4">
          {[
            { v: session.exercises.length, l: t('gym.overview.exercises') },
            { v: totalSets, l: t('gym.overview.totalSets') },
            { v: muscles, l: t('gym.overview.muscles') },
          ].map((s) => (
            <View key={s.l} className="flex-1 items-center">
              <Text className="font-display text-xl text-tx-primary" style={{ fontVariant: ['tabular-nums'] }}>{s.v}</Text>
              <AppText variant="label" color="muted" className="mt-0.5 uppercase">{s.l}</AppText>
            </View>
          ))}
        </View>

        {/* Focusable on web so a keyboard can scroll a long list: its rows are not buttons. */}
        <ScrollView focusable={web} className="flex-1" contentContainerStyle={{ padding: 20, gap: 8 }}>
          {session.exercises.length === 0 ? (
            <View className="items-center gap-3 py-16">
              <Dumbbell size={40} color={colors.txMuted} />
              <AppText variant="body" color="muted">{t('gym.overview.empty')}</AppText>
            </View>
          ) : (
            session.exercises.map((ex, i) => {
              const done = exerciseDone(ex.sets)
              return (
                <View key={i} className={`flex-row items-center gap-3 rounded-2xl border p-3 ${done ? 'border-brand-500/30 bg-brand-500/5' : 'border-surface-border bg-surface-base'}`}>
                  <View className="h-8 w-8 items-center justify-center rounded-full border border-surface-border bg-surface-muted">
                    <Text className="font-sans-bold text-sm" style={{ color: done ? accent : colors.txMuted }}>{i + 1}</Text>
                  </View>
                  {ex.exercise.image_url ? (
                    <Image source={{ uri: ex.exercise.image_url }} className="h-10 w-10 rounded-xl bg-surface-muted" />
                  ) : (
                    <View className="h-10 w-10 items-center justify-center rounded-xl border border-brand-500/20 bg-brand-500/10">
                      <Dumbbell size={16} color={accent} />
                    </View>
                  )}
                  <View className="flex-1">
                    <AppText variant="bodySemibold" numberOfLines={1}>{ex.exercise.name}</AppText>
                    <View className="mt-0.5 flex-row items-center gap-2">
                      <MuscleBadge muscle={ex.exercise.muscle_group} border />
                      {supersetInfo(session.exercises, i) ? <SupersetMarker {...supersetInfo(session.exercises, i)!} /> : null}
                      <AppText variant="caption" color="muted">{t('common.count.sets', { count: progressOf(ex.sets).total })}</AppText>
                    </View>
                  </View>
                  {done ? <CheckCircle2 size={16} color={accent} /> : null}
                </View>
              )
            })
          )}
        </ScrollView>

        <View className="gap-2 border-t border-surface-border px-5 pt-4" style={{ paddingBottom: restShown ? 16 : insets.bottom + 16 }}>
          <Pressable onPress={() => setShowPicker(true)} accessibilityRole={WEB_BUTTON} className={`flex-row items-center justify-center gap-2 rounded-2xl border border-surface-border bg-surface-muted py-3 active:scale-95 ${interactive('hover:bg-surface-border')}`}>
            <Plus size={16} color={colors.txSecondary} />
            <Text className="font-sans-semibold text-sm text-tx-secondary">{t('workouts.active.addExercise')}</Text>
          </Pressable>
          {session.exercises.length > 0 ? (
            <Pressable onPress={() => openExercise(firstOpenExercise(session.exercises))} accessibilityRole={WEB_BUTTON} className={`flex-row items-center justify-center gap-2 rounded-2xl bg-primary py-4 active:scale-95 ${interactive('hover:bg-primary-hover')}`}>
              <Play size={20} color="#ffffff" />
              <Text className="font-sans-bold text-base text-white">{completedSets > 0 ? t('gym.overview.continueWorkout') : t('gym.overview.startWorkout')}</Text>
            </Pressable>
          ) : null}
        </View>
      </>,
    )
  }

  // A stale/out-of-range index just renders nothing for one frame; the clamp effect
  // above fixes activeIdx (no store writes during render).
  if (!ex) return null
  const type = trackingTypeOf(ex.exercise)
  const inputs = setInputs(type)

  // ── Exercise info ─────────────────────────────────────────
  if (phase === 'exercise-info') {
    const exercise = ex.exercise
    const equipLabel = equipmentLabel(exercise.equipment)
    const descLines = exerciseSteps(exercise)
    const repsVals = ex.sets.map((s) => s.target_reps).filter((r) => r > 0)
    const durVals = inputs.duration ? ex.sets.map((s) => planTarget(s).target_duration ?? 0).filter((d) => d > 0) : []
    const wtVals = ex.sets.map((s) => displayWeight(s.target_weight, wUnit)).filter((w) => w > 0)
    const infoDetails = [
      muscleLabel(exercise.muscle_group),
      ...(equipLabel && exercise.equipment !== 'other' ? [equipLabel] : []),
      ...(exercise.category ? [categoryLabel(exercise.category)] : []),
    ]
    const planStats = [
      { icon: Layers, label: t('gym.labels.sets'), value: String(progressOf(ex.sets).total) },
      ...(inputs.reps ? [{ icon: Repeat, label: t('gym.labels.reps'), value: numericRange(repsVals) }] : []),
      ...(durVals.length > 0 ? [{ icon: Timer, label: t('gym.labels.time'), value: formatTarget({ target_duration: Math.max(...durVals) }, { unit: wUnit, t }) }] : []),
      // No target weight is nothing to show, not "— lb".
      ...(inputs.weight && wtVals.length > 0 ? [{ icon: Dumbbell, label: t('gym.labels.weight'), value: `${numericRange(wtVals)} ${wUnit}` }] : []),
    ]
    return overlay(
      <>
        {topBar}
        <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 20 }}>
          {exercise.image_url && !imgFailed ? (
            <ExerciseMotion source={{ uri: exercise.image_url }} endUrl={exercise.photo_id ? undefined : exercise.image_url_end} onError={() => setImgFailed(true)} className="h-52 w-full bg-surface-muted" />
          ) : null}
          <View className="gap-5 px-5 pb-4 pt-5">
            {/* The negative margin puts the button's padding in this view's padding, so the text
                lines up and the whole pressed area stays inside the parent (Android drops touches
                outside a parent's bounds). */}
            {pill}
            <View className="-mx-2 -my-1.5 flex-row">
              <ExerciseSwitcher ref={switcherRef} title name={exercise.name} current={activeIdx + 1} total={session.exercises.length} details={infoDetails} superset={supersetInfo(session.exercises, activeIdx)} onPress={openSwitcher}>
                <MuscleBadge muscle={exercise.muscle_group} wide border />
                {equipLabel && exercise.equipment !== 'other' ? (
                  <View className="rounded-full border border-surface-border bg-surface-muted px-3 py-1"><AppText variant="caption" color="secondary">{equipLabel}</AppText></View>
                ) : null}
                {exercise.category ? (
                  <View className="rounded-full border border-surface-border bg-surface-muted px-3 py-1"><AppText variant="caption" color="secondary" className="capitalize">{categoryLabel(exercise.category)}</AppText></View>
                ) : null}
              </ExerciseSwitcher>
            </View>

            {/* Plan */}
            <View className="flex-row rounded-2xl border border-surface-border bg-surface-raised p-4">
              {planStats.map(({ icon: Ico, label, value }, i) => (
                <View key={label} className={`flex-1 items-center gap-1.5 ${i > 0 ? 'border-l border-surface-border' : ''}`}>
                  <Ico size={16} color={accent} />
                  <Text className="font-display text-xl text-tx-primary" style={{ fontVariant: ['tabular-nums'] }}>{value}</Text>
                  <AppText variant="label" color="muted" className="uppercase">{label}</AppText>
                </View>
              ))}
            </View>

            {/* Rest */}
            <View className="rounded-2xl border border-surface-border bg-surface-raised p-4">
              <View className="flex-row items-center gap-2">
                <Timer size={16} color={accent} />
                <AppText variant="label" color="muted" className="uppercase">{t('gym.info.restTitle')}</AppText>
              </View>
              <AppText variant="caption" color="muted" className="mb-3 mt-1">{t('gym.info.restHint')}</AppText>
              <View className="mt-3">
                <RestPicker value={ex.rest_seconds ?? (settings.rest_seconds_default ?? 90)} onChange={(secs) => setExerciseRest(activeIdx, secs)} />
              </View>
            </View>

            {exercise.secondary_muscles?.length > 0 ? (
              <View>
                <AppText variant="label" color="muted" className="mb-2 uppercase">{t('exercises.detail.alsoWorks')}</AppText>
                <View className="flex-row flex-wrap items-center gap-1.5">
                  <CollapsibleChips compact items={exercise.secondary_muscles} renderChip={(m) => <MuscleBadge key={m} muscle={m} border />} />
                </View>
              </View>
            ) : null}

            {/* Muscle diagram */}
            <View className="rounded-2xl border border-surface-border bg-surface-raised p-4">
              <AppText variant="label" color="muted" className="mb-3 uppercase">{t('exercises.detail.musclesWorked')}</AppText>
              <MuscleDiagram exercise={exercise} />
            </View>

            {descLines.length > 0 ? <InstructionSteps steps={descLines} numbered={!exercise.is_custom} heading={false} /> : null}
          </View>
        </ScrollView>
        <View className="border-t border-surface-border px-5 pt-4" style={{ paddingBottom: restShown ? 16 : insets.bottom + 16 }}>
          <Pressable onPress={() => setPhase('exercise')} accessibilityRole={WEB_BUTTON} className={`flex-row items-center justify-center gap-2 rounded-2xl bg-primary py-4 active:scale-95 ${interactive('hover:bg-primary-hover')}`}>
            <Play size={20} color="#ffffff" />
            <Text className="font-sans-bold text-base text-white">{t('gym.info.begin')}</Text>
          </Pressable>
        </View>
      </>,
    )
  }

  // ── Exercise sets ─────────────────────────────────────────
  const set = ex.sets[shownIdx]

  return overlay(
    <>
      <Sky />
      <ExercisePage
        header={lineBar}
        switcherRef={switcherRef}
        onSwitcher={openSwitcher}
        onFinish={() => setConfirmFinish(true)}
        onHowTo={() => setPhase('exercise-info')}
        onNote={() => setNoteOpen(true)}
        onSetOptions={setOptionsFor}
        onShown={setShownIdx}
        announce={announce}
      />
      <Sheet open={noteOpen} onClose={() => setNoteOpen(false)} labelledBy="gym-note" width="sm">
        <View className="gap-2 px-6 pb-2">
          <View nativeID="gym-note"><AppText variant="heading">{t('gym.plate.note')}</AppText></View>
          <ExerciseNotes key={activeIdx} exIdx={activeIdx} notes={ex.notes} onSave={updateExerciseNotes} />
          <SheetButton label={t('common.done')} variant="muted" onPress={() => { Keyboard.dismiss(); setNoteOpen(false) }} />
        </View>
      </Sheet>
      {set || optionsFor != null ? (
        <SetOptionsSheet
          open={optionsFor != null}
          onClose={() => setOptionsFor(null)}
          setLabel={ex.sets[optionsFor ?? shownIdx] ? setOrdinalLabel(t, setOrdinals(ex.sets)[optionsFor ?? shownIdx]) : ''}
          exerciseName={ex.exercise.name}
          isWarmup={!!ex.sets[optionsFor ?? shownIdx]?.is_warmup}
          rpe={ex.sets[optionsFor ?? shownIdx]?.rpe}
          onWarmupChange={(on) => setWarmup(activeIdx, optionsFor ?? shownIdx, on)}
          onRpeChange={(v) => setRpe(activeIdx, optionsFor ?? shownIdx, v)}
          onRemove={ex.sets.length > 1 && optionsFor != null ? () => removeSet(activeIdx, optionsFor) : undefined}
        />
      ) : null}
    </>,
  )
}
