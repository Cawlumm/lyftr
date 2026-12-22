import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AccessibilityInfo, Keyboard, Platform, Pressable, ScrollView, Text, View, type ScrollViewInstance } from 'react-native'
import { router, useNavigation } from 'expo-router'
import { CheckCircle2, CircleDot, Dumbbell, Flag, Plus, Timer, Trash2, X } from '../../../src/components/ui/icons'
import { currentRound, exerciseDone, cursorSet, sessionProgress, sessionTitle, groupColorIndex, groupOf, isLinkedToNext, nextSupersetTarget, restLabel, roundRest, totalRounds, useAsyncAction, weightShort, type Exercise, formatElapsed, occurrenceKeys, remapIndex, useElapsedSeconds, useTranslation } from '@lyftr/shared'
import { AppText, ConfirmSheet, KeyboardDoneAccessory, Screen, scrollBleed } from '../../../src/components/ui'
import { WEB_BUTTON, currentStep, interactive, touchTarget } from '../../../src/components/ui/interaction'
import { KeyboardAvoid, useKeyboardUp } from '../../../src/components/ui/KeyboardAvoid'
import { sessionFinishLine } from '../../../src/components/workouts/finishSummaryLine'
import { RestTimerBanner } from '../../../src/components/workouts/RestTimerBanner'
import { UnitAsk } from '../../../src/components/settings/UnitQuestion'
import { applyRestOnToggle } from '../../../src/lib/restOnSetToggle'
import { ActiveExerciseCard, SupersetStatusToast } from '../../../src/components/workouts/ActiveExerciseCard'
import { useNarrow } from '../../../src/components/workouts/SetFields'
import { SetsBar, setHaptic } from '../../../src/components/workouts/setMotion'
import { ExercisePicker } from '../../../src/components/workouts/ExercisePicker'
import { AddSupersetPill, SupersetBlock, SupersetConnector, SupersetRestFooter, SupersetSheet } from '../../../src/components/workouts/superset'
import { ExerciseQueueRow, QUEUE_ROW_H } from '../../../src/components/workouts/ExerciseQueueRow'
import { GymModeWorkout, firstOpenExercise } from '../../../src/components/workouts/GymModeWorkout'
import { ReorderButton, ReorderExercisesSheet } from '../../../src/components/workouts/ReorderExercisesSheet'
import { useRevealNext } from '../../../src/components/workouts/useRevealNext'
import { useStableCallback } from '../../../src/hooks/useStableCallback'
import { useSettingsStore, useTrainingHistory, useWorkoutSession } from '../../../src/lib/lyftr'
import { leaveFinishedWorkout } from '../../../src/lib/leaveFinishedWorkout'
import { useFirstFinish } from '../../../src/lib/firstFinish'
import { Sky } from '../../../src/components/ui/Sky'
import { useSessionLifter, useWeightTip } from '../../../src/lib/useSessionLifter'
import { muscleLabel } from '../../../src/utils/exerciseUtils'
import { pairLive } from '../../../src/lib/pairLiveSession'
import { finishConfirmCopy } from '../../../src/lib/finishConfirm'
import { finishWorkout } from '../../../src/lib/finishWorkout'
import { newSessionExercise } from '../../../src/lib/sessionExercise'
import { SwapExercisePicker } from '../../../src/components/workouts/SwapExercisePicker'
import { useWorkoutOutcome } from '../../../src/lib/workoutOutcome'
import { markRedirectedStack, resetTabToRoot } from '../../../src/lib/tabStacks'
import { haptic } from '../../../src/lib/haptics'
import { useTheme } from '../../../src/theme/useTheme'
import { useDisplayUnit } from '../../../src/lib/useUnitKnown'

// The list's top padding and the gap between cards; jumpToExercise adds up positions with it.
const CARD_GAP = 12
// The "+ Superset" pill is 32px tall and sits in the list's flow, so it adds its height plus one more gap.
const JOINT_STEP = 32 + CARD_GAP
// Inside a superset block: the tinted header (12 + 36 + 12 + border), and a connector between
// members (6 + ~30 pill + 6). Estimates are enough: the scroll lands a little above the card.
const BLOCK_HEAD = 62
const CONNECTOR_STEP = 42
const TOAST_MS = 3000

// The clock is its own component so its once-a-second tick re-renders this one Text, not the
// whole workout screen (which rebuilt every superset block and header each second).
function ElapsedClock({ startedAt, color }: { startedAt: string | undefined; color: string }) {
  const elapsed = useElapsedSeconds(startedAt)
  return <Text className="font-sans text-sm" style={{ color, fontVariant: ['tabular-nums'] }}>{formatElapsed(elapsed)}</Text>
}

const chipHit = touchTarget(44, 26)

export default function ActiveWorkout() {
  const { t } = useTranslation()
  const session = useWorkoutSession((s) => s.session)
  const updateSet = useWorkoutSession((s) => s.updateSet)
  const updateExerciseNotes = useWorkoutSession((s) => s.updateExerciseNotes)
  const addSet = useWorkoutSession((s) => s.addSet)
  const removeSet = useWorkoutSession((s) => s.removeSet)
  const setWarmup = useWorkoutSession((s) => s.setWarmup)
  const setRpe = useWorkoutSession((s) => s.setRpe)
  const removeExercise = useWorkoutSession((s) => s.removeExercise)
  const addExercise = useWorkoutSession((s) => s.addExercise)
  const moveExercise = useWorkoutSession((s) => s.moveExercise)
  const unlinkFromNext = useWorkoutSession((s) => s.unlinkFromNext)
  const cancelSession = useWorkoutSession((s) => s.cancelSession)
  const openGym = useWorkoutSession((s) => s.openGym)
  const setOutcome = useWorkoutOutcome((s) => s.setOutcome)

  const settings = useSettingsStore((s) => s.settings)
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const shownUnit = useDisplayUnit()
  const wUnit = weightShort(shownUnit)
  const { colors, accent } = useTheme()

  const [confirmCancel, setConfirmCancel] = useState(false)
  const keyboardUp = useKeyboardUp()
  const [confirmFinish, setConfirmFinish] = useState(false)
  // Reopening a workout one exercise at a time opens on the one still to do.
  const [activeExIdx, setActiveExIdx] = useState(() => firstOpenExercise(useWorkoutSession.getState().session?.exercises ?? []))
  const [showPicker, setShowPicker] = useState(false)
  const [showReorder, setShowReorder] = useState(false)
  const [swapFor, setSwapFor] = useState<number | null>(null)
  const setWorkoutLayout = useSettingsStore((s) => s.setWorkoutLayout)
  // The exercise the list is to scroll to once it has been drawn, after a switch from the plate.
  const scrollToExercise = useRef<number | null>(null)

  const scrollRef = useRef<ScrollViewInstance>(null)
  // Heights by exercise rather than y by slot: react-native-web reports onLayout only when a
  // view resizes (ResizeObserver), so a card that merely changes place after a reorder never
  // re-reports its y. Summing the heights in the current order stays right on both.
  const cardH = useRef(new Map<string, number>())
  const keysRef = useRef<string[]>([])
  // Each stretch of the list - one standalone exercise or a whole superset block - is measured
  // as a unit; the members inside a block are summed from their own heights.
  const segH = useRef(new Map<string, number>())
  const segsRef = useRef<{ start: number; end: number }[]>([])
  const guidedRef = useRef(false)
  const pillsRef = useRef(true)
  const [sheet, setSheet] = useState<{ index: number; preselect?: number } | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current) }, [])

  useEffect(() => {
    fetchSettings()
  }, [fetchSettings])

  // The help a first workout gets. Asked for here too: a workout can be opened without Home, whose
  // list is what usually answers it.
  const stage = useSessionLifter()
  const weightTip = useWeightTip(stage)
  const guided = stage.guided
  const narrow = useNarrow()
  useEffect(() => {
    if (useTrainingHistory.getState().finished === null) void useTrainingHistory.getState().refresh()
  }, [])

  // After the stacks have reported their state to the tabs.
  const navigation = useNavigation()
  useEffect(() => {
    const id = setTimeout(() => markRedirectedStack(navigation.getParent(), 'workouts'), 0)
    return () => clearTimeout(id)
  }, [navigation])

  // Open gym mode overlay immediately when landing here in gym layout (web parity).
  useEffect(() => {
    if (settings.workout_layout === 'gym' && session) openGym()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A finished first workout is left by a page opened over it (leaveFinishedWorkout). When that page is
  // left, this screen has nothing more to show, so the tab goes back to its list. Not sooner: building
  // and fetching the list would cost the finish page frames. Only after that page: a workout discarded
  // from the Start page also ends out of sight, and the person is in the middle of that page.
  const firstDone = useFirstFinish((s) => s.finish !== null)
  const covered = useRef(false)
  const ended = !session
  if (ended && firstDone) covered.current = true
  useEffect(() => {
    if (ended && (firstDone || !covered.current)) return
    if (ended) navigation.getParent()?.dispatch(resetTabToRoot('workouts') as never)
    covered.current = false
  }, [ended, firstDone, navigation])

  const goHome = () => router.replace('/workouts')

  // The sheet stays OPEN when this fails. The session is intact and the server may
  // be reachable again in a moment, so the retry belongs under the finger that just
  // tapped Finish - the alternative, dismissing to a banner at the top of a scrolled
  // list, is what #145 felt like from the user's seat.
  const finish = useAsyncAction(async () => {
    const result = await finishWorkout()
    if (result === 'saved') haptic.success()
    else haptic.tap()
    leaveFinishedWorkout()
  }, t('workouts.active.saveFailed'))

  const { nextRef, topRef, reveal } = useRevealNext(scrollRef)

  const jumpToExercise = useCallback((idx: number) => {
    setActiveExIdx(idx)
    if (guidedRef.current) {
      // Everything above the open exercise is a one-line row.
      requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: Math.max(0, idx * (QUEUE_ROW_H + CARD_GAP)), animated: true }))
      return
    }
    let y = CARD_GAP
    for (const seg of segsRef.current) {
      if (idx > seg.end) {
        y += (segH.current.get(keysRef.current[seg.start]) ?? 0) + CARD_GAP + (pillsRef.current ? JOINT_STEP : 0)
        continue
      }
      if (seg.end > seg.start) {
        y += BLOCK_HEAD
        for (let j = seg.start; j < idx; j++) y += (cardH.current.get(keysRef.current[j]) ?? 0) + CONNECTOR_STEP
      }
      break
    }
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true }))
  }, [])

  const handleCardLayout = useStableCallback((idx: number, height: number) => {
    const key = keysRef.current[idx]
    if (key) cardH.current.set(key, height)
  })

  const requestFinish = useCallback(() => setConfirmFinish(true), [])
  const openReorder = useCallback(() => setShowReorder(true), [])

  // The highlighted exercise follows the one it was on, not the slot.
  const handleMove = useCallback((from: number, to: number) => {
    moveExercise(from, to)
    setActiveExIdx((a) => remapIndex(a, from, to))
  }, [moveExercise])

  // useStableCallback (not plain closure): this is passed to the memoized
  // ActiveExerciseCard for every exercise, so it must keep a permanently stable
  // identity — this screen re-renders on every session change, and a fresh closure
  // here (it reads `session`/`activeExIdx`) would invalidate every card's memo on
  // every tap, not just the touched one.
  const handleCompleteSet = useStableCallback((exIdx: number, setIdx: number) => {
    // Tapping the check means you're done typing this set — drop the keyboard so the row
    // settles and nothing reflows later (e.g. a rest timer starting under a raised board).
    Keyboard.dismiss()
    // Impact only when a set becomes completed (not on un-toggle).
    const wasCompleted = applyRestOnToggle(exIdx, setIdx)
    if (!wasCompleted) setHaptic(useWorkoutSession.getState().session?.exercises[exIdx]?.sets ?? [])
    // After a tick in a superset the highlight moves to its partner; the list does not scroll,
    // so the card under the finger stays put.
    const target = wasCompleted ? null : nextSupersetTarget(useWorkoutSession.getState().session?.exercises ?? [], exIdx, setIdx)
    const focus = target?.exIdx ?? exIdx
    if (focus !== activeExIdx) setActiveExIdx(focus)
    if (!wasCompleted && !groupOf(useWorkoutSession.getState().session?.exercises ?? [], exIdx)) reveal()
    // Mid-round only: a finished round starts the rest timer, which says what comes next.
    const rows = useWorkoutSession.getState().session?.exercises ?? []
    if (!wasCompleted && target && target.exIdx !== exIdx && groupOf(rows, exIdx) && !roundRest(rows, exIdx, setIdx).rest) {
      const message = t('workouts.superset.toastNext', { done: rows[exIdx].exercise.name, next: rows[target.exIdx].exercise.name })
      setToast(message)
      if (toastTimer.current) clearTimeout(toastTimer.current)
      toastTimer.current = setTimeout(() => setToast(null), TOAST_MS)
      if (Platform.OS !== 'web') AccessibilityInfo.announceForAccessibility(message)
    }
  })

  const openPairSheet = useStableCallback((i: number) => setSheet({ index: i }))
  const openSwap = useStableCallback((i: number) => setSwapFor(i))

  // Both views are of the same workout: the switch keeps the exercise, and is remembered.
  const showList = () => {
    const at = useWorkoutSession.getState().gymExIdx
    setActiveExIdx(at)
    scrollToExercise.current = at
    void setWorkoutLayout('list')
  }
  const showPlate = () => {
    const st = useWorkoutSession.getState()
    const rows = st.session?.exercises ?? []
    const at = Math.max(0, Math.min(activeExIdx, rows.length - 1))
    if (at !== st.gymExIdx || st.gymPhase !== 'exercise') st.setGymState('exercise', at, cursorSet(rows[at]?.sets ?? []))
    openGym()
    void setWorkoutLayout('gym')
  }

  const removeFromSuperset = useStableCallback((i: number) => {
    const rows = () => useWorkoutSession.getState().session?.exercises ?? []
    if (isLinkedToNext(rows(), i)) unlinkFromNext(i)
    if (isLinkedToNext(rows(), i - 1)) unlinkFromNext(i - 1)
  })

  const createSuperset = (partner: number) => {
    if (!sheet) return
    const exercises = useWorkoutSession.getState().session?.exercises ?? []
    const a = exercises[sheet.index]?.exercise.name
    const b = exercises[partner]?.exercise.name
    const moves = pairLive(sheet.index, partner)
    if (moves.length) setActiveExIdx((cur) => moves.reduce((at, m) => remapIndex(at, m.from, m.to), cur))
    setSheet(null)
    if (Platform.OS !== 'web') {
      AccessibilityInfo.announceForAccessibility(t('workouts.superset.linkedA11y', { a, b }))
    }
  }

  // Mid-session add: web routes to a picker page, but the gym overlay would cover a
  // routed page — so both modes open the ExercisePicker modal (1 blank set, web parity).
  const addExerciseFromPicker = (exercise: Exercise) => {
    addExercise(newSessionExercise(exercise))
    setShowPicker(false)
  }

  // In gym layout the full-screen gym overlay IS the interface — render it HERE (inside
  // this tab screen), not at the root, so its bottom:0 sits above the tab bar and you can
  // still tap other tabs to leave a running session. When the session ends (session=null
  // on finish/discard) fall back to a neutral surface — never the list-mode UI — so it
  // can't flash through on the gym exit: react-native-screens freezes this screen's
  // snapshot at router.replace() time (before React commits session=null), and a blank
  // one never slides out during the transition.
  if (settings.workout_layout === 'gym') return session ? <GymModeWorkout onList={showList} /> : <View className="flex-1 bg-surface-base" />

  // The page that is about to open over this one starts under the same sky, and keeps it while leaving.
  if (!session && (firstDone || covered.current)) return <View className="flex-1 bg-surface-base"><Sky tall /></View>
  if (!session) {
    return (
      <Screen maxWidth="medium">
        <View className="flex-1 items-center justify-center gap-3 py-20">
          <View className="h-12 w-12 items-center justify-center rounded-xl border border-surface-border bg-surface-muted">
            <Dumbbell size={24} color={colors.txMuted} />
          </View>
          <AppText variant="bodySemibold">{t('workouts.active.noWorkout.title')}</AppText>
          <AppText variant="caption" color="muted">{t('workouts.active.noWorkout.hintTab')}</AppText>
          <Pressable onPress={goHome} accessibilityRole={WEB_BUTTON} className={`mt-2 min-h-11 justify-center rounded-full bg-cta px-5 py-2.5 active:scale-95 ${interactive('hover:bg-cta-hover')}`}>
            <AppText variant="bodySemibold" className="text-cta-ink">{t('workouts.active.noWorkout.goWorkouts')}</AppText>
          </Pressable>
        </View>
      </Screen>
    )
  }

  const { done: completedSets, total: totalSets } = sessionProgress(session.exercises)
  const allComplete = totalSets > 0 && completedSets === totalSets
  const finishCopy = finishConfirmCopy(t, completedSets, totalSets, session.exercises.reduce((n, ex) => n + ex.sets.filter((s) => s.completed).length, 0))
  const summaryLine = confirmFinish && !finishCopy.nothingToSave ? sessionFinishLine(t, session, shownUnit) : ''
  const rowKeys = occurrenceKeys(session.exercises.map((e) => e.exercise_id))
  keysRef.current = rowKeys
  guidedRef.current = guided
  // Pairing two exercises is not for someone's first workouts; it stays in the exercise menu.
  pillsRef.current = !stage.firstWorkouts
  // A removed exercise can leave the index past the end, and then nothing would be open.
  const openIdx = Math.min(activeExIdx, session.exercises.length - 1)
  const nextIdx = session.exercises.findIndex((e, i) => i > openIdx && !exerciseDone(e.sets))

  return (
    <Screen maxWidth="medium">
      {/* Sticky-ish header */}
      <View className="-mx-5 border-b border-surface-border bg-surface-base px-5 pb-2 pt-3">
        <View className="flex-row items-center justify-between gap-3 pb-2.5">
          <View className="min-w-0 flex-1">
            <AppText variant="heading" headingLevel={1} numberOfLines={1}>{sessionTitle(session)}</AppText>
            <View className="mt-0.5 flex-row flex-wrap items-center gap-x-3 gap-y-0.5">
              <View className="flex-row items-center gap-1">
                <Timer size={14} color={accent} />
                <ElapsedClock startedAt={session.started_at} color={accent} />
              </View>
              <AppText variant="caption" color="muted">{guided && session.exercises.length > 0
                ? t('workouts.active.exerciseOf', { current: openIdx + 1, total: session.exercises.length })
                : t('workouts.active.setsDone', { done: completedSets, count: totalSets })}</AppText>
            </View>
          </View>
          {/* Up here and not on the card: the card's own heading has scrolled away by the time its sets
              are ticked. Only with one exercise open, or it would read as the whole workout's progress. */}
          {guided && !narrow && session.exercises[openIdx] ? (
            <SetsBar id={`${openIdx}:${session.exercises[openIdx].exercise_id}`} sets={session.exercises[openIdx].sets} />
          ) : null}
          <Pressable
            onPress={showPlate}
            accessibilityRole={WEB_BUTTON}
            accessibilityLabel={t('gym.view.plate')}
            className={`h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl active:bg-surface-muted ${interactive('hover:bg-surface-muted')}`}
          >
            <CircleDot size={20} color={colors.txMuted} />
          </Pressable>
          <Pressable
            onPress={() => setConfirmFinish(true)}
            accessibilityRole={WEB_BUTTON}
            className={`min-h-11 flex-shrink-0 flex-row items-center gap-2 rounded-xl px-4 py-2.5 active:scale-95 ${allComplete ? 'bg-cta' : 'border border-brand-500/30 bg-brand-500/10'} ${interactive(allComplete ? 'hover:bg-cta-hover' : 'hover:bg-brand-500/20')}`}
          >
            <Flag size={16} color={allComplete ? colors.ctaInk : accent} />
            <Text className={`font-sans-bold text-sm ${allComplete ? 'text-cta-ink' : ''}`} style={allComplete ? undefined : { color: accent }}>{t('workouts.active.finish')}</Text>
          </Pressable>
        </View>
        {/* progress bar */}
        <View className="h-0.5 bg-surface-muted">
          <View className="h-full bg-accent" style={{ width: `${totalSets > 0 ? (completedSets / totalSets) * 100 : 0}%` }} />
        </View>
        {/* Exercise pills */}
        {session.exercises.length > 1 && !guided ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="py-3" contentContainerStyle={{ gap: 6 }}>
            {session.exercises.map((ex, i) => {
              const done = exerciseDone(ex.sets)
              const active = i === openIdx
              return (
                <Pressable
                  key={rowKeys[i]}
                  onPress={() => jumpToExercise(i)}
                  accessibilityRole={WEB_BUTTON}
                  {...currentStep(active)}
                  style={chipHit.style}
                  className={chipHit.outer}
                >
                  <View className={`flex-row items-center gap-1.5 rounded-full border px-2.5 py-1 ${
                    done ? 'border-brand-500/30 bg-brand-500/15' : active ? 'border-brand-500/40 bg-brand-500/10' : 'border-surface-border bg-surface-muted'
                  } ${chipHit.inner}`}>
                  {done ? (
                    <CheckCircle2 size={12} color={accent} />
                  ) : (
                    <View className={`h-3.5 w-3.5 items-center justify-center rounded-full ${active ? 'bg-primary' : 'bg-surface-border'}`}>
                      <Text className="text-[9px] font-sans-bold" style={{ color: active ? '#fff' : colors.txMuted }}>{i + 1}</Text>
                    </View>
                  )}
                  <AppText variant="caption" color={done || active ? 'brand' : 'muted'} numberOfLines={1} className="max-w-[88px]">{ex.exercise.name}</AppText>
                  </View>
                </Pressable>
              )
            })}
          </ScrollView>
        ) : null}
      </View>

      <KeyboardAvoid androidOnly>
      <ScrollView
        ref={scrollRef}
        style={scrollBleed} showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 40, paddingTop: CARD_GAP, gap: CARD_GAP }}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => {
          const at = scrollToExercise.current
          if (at == null) return
          scrollToExercise.current = null
          jumpToExercise(at)
        }}
      >
        <View ref={topRef} collapsable={false} pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 1 }} />
        {session.exercises.length === 0 ? (
          <View className="items-center gap-1 py-16">
            <Dumbbell size={28} color={colors.txMuted} />
            <AppText variant="bodySemibold" className="mt-2">{t('workouts.active.empty.title')}</AppText>
            <AppText variant="caption" color="muted">{t('workouts.active.empty.hint')}</AppText>
          </View>
        ) : (
          (() => {
            const rows = session.exercises
            const segs: { start: number; end: number }[] = []
            for (let i = 0; i < rows.length;) {
              const g = groupOf(rows, i)
              const end = g ? g.end : i
              segs.push({ start: i, end })
              i = end + 1
            }
            segsRef.current = segs
            const card = (exIdx: number, g: ReturnType<typeof groupOf>, upNext: boolean) => (
              <ActiveExerciseCard
                key={rowKeys[exIdx]}
                index={exIdx}
                ex={rows[exIdx]}
                isActive={exIdx === openIdx}
                isLast={exIdx === rows.length - 1}
                wUnit={wUnit}
                weightUnit={settings.weight_unit}
                onCardLayout={handleCardLayout}
                onRemoveExercise={removeExercise}
                onNotesChange={updateExerciseNotes}
                onAddSet={addSet}
                onRemoveSet={removeSet}
                onSetWarmup={setWarmup}
                onSetRpe={setRpe}
                onUpdateSet={updateSet}
                onCompleteSet={handleCompleteSet}
                onJumpToExercise={jumpToExercise}
                onRequestFinish={requestFinish}
                supersetLetter={g?.letter}
                supersetPosition={g ? exIdx - g.start + 1 : undefined}
                supersetTotal={g ? g.end - g.start + 1 : undefined}
                supersetColorIndex={g ? groupColorIndex(rows, exIdx) : undefined}
                upNext={upNext}
                onPairWith={rows.length > 1 ? openPairSheet : undefined}
                onSwap={openSwap}
                onRemoveFromSuperset={removeFromSuperset}
                guided={guided}
                howToOpen={stage.howToOpen}
                weightTip={weightTip(rows[exIdx])}
                nextRef={exIdx === openIdx ? nextRef : undefined}
              />
            )
            return segs.map((seg, n) => {
              const g = groupOf(rows, seg.start)
              let body: ReactNode
              if (guided && (openIdx < seg.start || openIdx > seg.end)) {
                body = (
                  <View style={{ gap: CARD_GAP }}>
                    {rows.slice(seg.start, seg.end + 1).map((r, k) => (
                      <ExerciseQueueRow key={rowKeys[seg.start + k]} ex={r} index={seg.start + k} next={seg.start + k === nextIdx} onOpen={jumpToExercise} />
                    ))}
                  </View>
                )
              } else if (!g) {
                body = card(seg.start, null, false)
              } else {
                const total = totalRounds(rows, g.start, g.end)
                const round = currentRound(rows, g.start, g.end)
                const shown = Math.min(round, total - 1)
                const members = rows.slice(g.start, g.end + 1)
                // Mid-round: someone has ticked this round's set and the next member has not.
                const ticked = members.some((m) => m.sets[shown]?.completed)
                const upNextIdx = ticked ? members.findIndex((m) => m.sets[shown] && !m.sets[shown].completed) : -1
                let footer: ReactNode = null
                const rest = roundRest(rows, g.start, shown)
                const src = rows[rest.sourceExIdx]
                const seconds = src?.rest_seconds ?? settings.rest_seconds_default ?? 90
                if (settings.rest_enabled !== false && seconds > 0 && src) {
                  footer = (
                    <SupersetRestFooter
                      rest={restLabel(seconds)}
                      afterName={src.exercise.name}
                      nextRound={shown + 1 < total ? shown + 2 : null}
                      colorIndex={groupColorIndex(rows, g.start)}
                    />
                  )
                }
                body = (
                  <SupersetBlock
                    letter={g.letter}
                    colorIndex={groupColorIndex(rows, g.start)}
                    count={members.length}
                    round={round}
                    total={total}
                    live
                    footer={footer}
                  >
                    {members.map((_, k) => (
                      <Fragment key={rowKeys[g.start + k]}>
                        {k > 0 ? <SupersetConnector nextName={rows[g.start + k].exercise.name} colorIndex={groupColorIndex(rows, g.start)} /> : null}
                        {card(g.start + k, g, k === upNextIdx)}
                      </Fragment>
                    ))}
                  </SupersetBlock>
                )
              }
              return (
                <Fragment key={rowKeys[seg.start]}>
                  <View onLayout={(e) => segH.current.set(rowKeys[seg.start], e.nativeEvent.layout.height)}>{body}</View>
                  {n < segs.length - 1 && pillsRef.current ? (
                    <AddSupersetPill
                      aName={rows[seg.end].exercise.name}
                      bName={rows[seg.end + 1].exercise.name}
                      onPress={() => setSheet({ index: seg.end, preselect: seg.end + 1 })}
                    />
                  ) : null}
                </Fragment>
              )
            })
          })()
        )}

        {/* Footer */}
        <View className="mt-2 gap-2">
          <View className="flex-row gap-2">
            <Pressable onPress={() => setShowPicker(true)} accessibilityRole={WEB_BUTTON} className={`min-w-0 flex-1 flex-row items-center justify-center gap-2 rounded-2xl border border-surface-border bg-surface-muted px-3 py-3.5 active:scale-95 ${interactive('hover:bg-surface-border')}`}>
              <Plus size={16} color={colors.txSecondary} />
              <Text className="flex-shrink text-center font-sans-semibold text-sm text-tx-secondary">{t('workouts.active.addExercise')}</Text>
            </Pressable>
            {session.exercises.length > 1 ? <ReorderButton onPress={openReorder} size="footer" /> : null}
          </View>
          <Pressable onPress={() => setConfirmCancel(true)} accessibilityRole={WEB_BUTTON} className={`min-h-11 items-center justify-center py-2.5 active:opacity-60 ${interactive('rounded-lg hover:bg-surface-muted')}`}>
            <Text className="font-sans text-xs text-tx-muted">{t('workouts.active.cancelWorkout')}</Text>
          </Pressable>
        </View>
      </ScrollView>

      {/* Docked in-flow under the list, above the tab bar (which owns the bottom inset), edge to
          edge like the header. Hidden while the keyboard is up so the list keeps its room; rest
          keeps running in the store. */}
      {keyboardUp ? null : (
        <View className="-mx-5">
          <RestTimerBanner bottomInset={false} />
        </View>
      )}
      </KeyboardAvoid>

      {swapFor != null ? <SwapExercisePicker exIdx={swapFor} onClose={() => setSwapFor(null)} onSwapped={setActiveExIdx} /> : null}
      <UnitAsk />

      {/* Finish confirm */}
      <ConfirmSheet
        open={confirmFinish}
        icon={finishCopy.nothingToSave ? Trash2 : Flag}
        destructive={finishCopy.nothingToSave}
        title={finishCopy.title}
        summary={summaryLine || undefined}
        message={finishCopy.message}
        confirmLabel={finishCopy.confirmLabel}
        busyLabel={t('common.saving')}
        cancelLabel={t('workouts.active.keepGoing')}
        busy={finish.busy}
        error={finish.error}
        onConfirm={() => {
          if (finishCopy.nothingToSave) { setOutcome({ kind: 'discarded', session }); cancelSession(); router.replace('/workouts') } else void finish.run()
        }}
        onCancel={() => { setConfirmFinish(false); finish.reset() }}
      />

      {/* Cancel confirm */}
      <ConfirmSheet
        open={confirmCancel}
        icon={X}
        destructive
        title={t('workouts.active.cancelConfirm.title')}
        message={t('workouts.active.cancelConfirm.message')}
        confirmLabel={t('common.cancel')}
        cancelLabel={t('workouts.active.keepGoing')}
        onConfirm={() => { setOutcome({ kind: 'discarded', session }); cancelSession(); router.replace('/workouts') }}
        onCancel={() => setConfirmCancel(false)}
      />

      {showPicker ? (
        <ExercisePicker
          selectedIds={session.exercises.map((e) => e.exercise_id)}
          onSelect={addExerciseFromPicker}
          howToAction={session.name ? t('workouts.howTo.addTo', { name: sessionTitle(session) }) : undefined}
          onClose={() => setShowPicker(false)}
        />
      ) : null}

      {sheet ? (() => {
        const rows = session.exercises
        const cur = rows[sheet.index]
        const group = groupOf(rows, sheet.index)
        const partnerRest = rows[sheet.preselect ?? sheet.index]?.rest_seconds ?? cur?.rest_seconds ?? settings.rest_seconds_default ?? 90
        return (
          <SupersetSheet
            visible
            currentName={cur?.exercise.name ?? ''}
            currentIndex={sheet.index}
            candidates={rows
              .map((r, index) => ({ index, name: r.exercise.name, muscle: muscleLabel(r.exercise.muscle_group), imageUrl: r.exercise.image_url, photo: { exerciseId: r.exercise_id, photoId: r.exercise.photo_id } }))
              .filter((c) => c.index !== sheet.index && !(group && c.index >= group.start && c.index <= group.end))}
            preselect={sheet.preselect}
            restLabel={settings.rest_enabled !== false && partnerRest > 0 ? restLabel(partnerRest) : undefined}
            onCreate={createSuperset}
            onClose={() => setSheet(null)}
          />
        )
      })() : null}

      <SupersetStatusToast message={toast} />

      <ReorderExercisesSheet
        open={showReorder}
        names={session.exercises.map((e) => e.exercise.name)}
        rowKeys={rowKeys}
        groups={session.exercises.map((e) => e.superset_group)}
        onMove={handleMove}
        onClose={() => setShowReorder(false)}
      />

      {/* iOS Done bar above the numeric keyboard (reps/weight fields reference it). */}
      <KeyboardDoneAccessory />
    </Screen>
  )
}
