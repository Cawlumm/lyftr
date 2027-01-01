import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { usePathname } from 'expo-router'
import type { TFunction } from 'i18next'
import { BackHandler, Keyboard, Platform, Pressable, ScrollView, Text, View, useWindowDimensions, type PressableInstance, type TextInputInstance } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { FadeIn, SlideInDown, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated'
import { shortExerciseName,
  bestSet, exerciseDone, unitKnown, clampStep, displayToMeters, displayWeight, formatDuration, groupOf, MAX_DURATION_SECONDS,
  formatSet, lastSetFor, lastTimeWords, nextOpenExercise, cursorSet, restLabel, sessionSetEffort, metersToDisplay, nextSupersetTarget, paceLabel, roundRest, setInputs, setOrdinals, setsBefore, setStep, platesFor, shownTarget, trackingTypeOf, useTranslation,
  needsWeight, holdsTwoDumbbells, weightShort, againstLast, type ActiveSessionExercise, type ActiveSessionSet, type SetValues,
} from '@lyftr/shared'
import { AppText } from '../../ui'
import { KeyboardAvoid } from '../../ui/KeyboardAvoid'
import { PadKeys, PutAway, putAway, useFoot, useOwnKeys } from '../../ui/Pad'
import { useOnPhone } from '../../../lib/onPhone'
import { writeSetValue, gymFieldId, type GymPad } from './useGymPad'
import { About, Back, Flame, Gauge, OnePlate, Sets, Trash2, Undo2, X } from '../../ui/icons'
import { WEB_BUTTON, interactive } from '../../ui/interaction'
import { MEMBER, PLATE } from '../../ui/objects/hues'
import { useTheme } from '../../../theme/useTheme'
import { DURATION, EASING } from '../../../theme/motion'
import { useMotion } from '../../../lib/useMotion'
import { useBests, useLastSets, useSettingsStore, useWorkoutSession } from '../../../lib/lyftr'
import { numberRule } from '../../ui/numberRule'
import { useDisplayUnit, useUnitAsk } from '../../../lib/useUnitKnown'
import { useStableCallback } from '../../../hooks/useStableCallback'
import { GYM_MOMENT } from '../../../theme/lyftrMotion'
import { useLastTimes } from '../../../lib/useLastTime'
import { useLookAt } from '../../../lib/useLookFirst'
import { useSessionLifter, useWeightTip } from '../../../lib/useSessionLifter'
import { applyRestOnToggle } from '../../../lib/restOnSetToggle'
import { haptic } from '../../../lib/haptics'
import { muscleLabel } from '../../../utils/exerciseUtils'
import { setHaptic } from '../setMotion'
import { WeightTip } from '../HowToCard'
import { EquipmentTile } from '../EquipmentTile'
import { ExerciseImage } from '../ExerciseImage'
import { HowTo } from '../HowTo'
import { FirstSet, type Hint } from './FirstSet'
import { FirstTime } from './FirstTime'
import { UnitSwitch } from './UnitSwitch'
import { setOrdinalInline, setOrdinalLabel } from '../SetOptionsSheet'
import type { SetField } from '../SetFields'
import { HollowPlate, SetPlate } from './SetPlate'
import { plateNumberText, shortWords } from './words'
import { SetBar, stepKey, type Landing } from './SetBar'
import { SupersetLine } from './SupersetLine'
import { turnShare, useTurns } from './hop'
import { RestStrip, Rim, type Then } from './RestStrip'
import { WorkoutButton } from './MainButton'
import { ActionRow, type Act } from './ActionRow'
import { RoundButton } from '../../ui/RoundButton'
import { useSwipe } from './useSwipe'
import { actionFor, memberTag, plateColour, roundOf, shownSet, type Step } from './model'
import { BestMoment, type Best } from './BestMoment'
import { newBestsOf, useGymMotion } from './moments'
import { SetList, type SetListActions, type SetListHandle } from './SetList'

// Two sets logged within this are one breath: the plate is simply on the bar.
const QUICK_MS = 700
// A second tap this soon after the button did something is the same tap.
const DOUBLE_MS = 300
// Under this a phone gets the smaller bar, strip and button.
const SHORT_HEIGHT = 760
// Under this the plate needs every line: the top one goes while the keys are up, and the slot is lower.
const TINY_HEIGHT = 640
// The one place under the plate: one height in every state, so the plate keeps its place and size.
const SLOT = 76
const TINY_SLOT = 62
const LARGE_SLOT = 96
const CROSS_MS = 160
const UNSEEN = { opacity: 0, pointerEvents: 'none' as const }
const LET_THROUGH = { pointerEvents: 'box-none' as const }
// A mouse drag across words would select them, and a browser ends a swipe that selects.
const NO_SELECT = Platform.OS === 'web' ? ({ userSelect: 'none' } as object) : undefined
// Faded out, a page is not drawn at all on the web, so nothing there is found or tabbed to.
const GONE = Platform.OS === 'web' ? ({ visibility: 'hidden' } as object) : undefined
const outOfReach = (out: boolean) => ({
  'aria-hidden': out,
  accessibilityElementsHidden: out,
  importantForAccessibility: (out ? 'no-hide-descendants' : 'auto') as 'no-hide-descendants' | 'auto',
  ...(out && Platform.OS === 'web' ? ({ inert: true } as object) : null),
})

const session = () => useWorkoutSession.getState()
const rowsNow = () => session().session?.exercises ?? []
// How to lies over the plate; the set and its numbers stay where they were.
const openHowTo = () => session().setGymState('exercise-info', session().gymExIdx, session().gymSetIdx)
const closeHowTo = () => session().setGymState('exercise', session().gymExIdx, session().gymSetIdx)
const howToOpen = () => session().gymPhase === 'exercise-info'
const restRuns = () => {
  const { restEndsAt, restPausedRemainingMs } = session()
  return restPausedRemainingMs != null || (restEndsAt != null && restEndsAt > Date.now())
}

// The numbers a set would be saved with if it were ticked now. With the unit unknown no weight or
// distance is among them.
function savedValues(row: ActiveSessionExercise, s: ActiveSessionSet, unit: string): SetValues {
  const type = trackingTypeOf(row.exercise)
  const inputs = setInputs(type)
  const effort = sessionSetEffort(s, type)
  return {
    reps: inputs.reps ? s.actual_reps || s.target_reps : 0,
    weight: inputs.weight && unit ? s.actual_weight || s.target_weight : 0,
    duration: effort.duration ?? 0,
    distance: unit ? effort.distance ?? 0 : 0,
  }
}

// Words for them; none when there is nothing to say.
function savedWords(row: ActiveSessionExercise, s: ActiveSessionSet, unit: string, t: TFunction): string {
  const v = savedValues(row, s, unit)
  return v.reps || v.duration || v.distance ? formatSet(v, { unit, t }) : ''
}

/** How a finished exercise's best set stands against last time's, in words. */
function thanLast(found: NonNullable<ReturnType<typeof againstLast>>, unit: string, t: TFunction): string {
  const { top, was } = found
  if (!was) return ''
  const more = unit ? displayWeight(top.weight, unit) - displayWeight(was.weight, unit) : 0
  const amount = `${plateNumberText(Math.abs(more))} ${unit}`
  if (more) return t(more > 0 ? 'gym.done.up' : 'gym.done.down', { amount })
  const reps = top.reps - was.reps
  if (reps) return t(reps > 0 ? 'gym.done.upReps' : 'gym.done.downReps', { count: Math.abs(reps) })
  return t('gym.done.same')
}

// A superset's name comes up with its plate.
function ComesIn({ id, still, children }: { id: number; still: boolean; children: ReactNode }) {
  const { turn, at } = useTurns(id, GYM_MOMENT.hop.nameMs)
  const style = useAnimatedStyle(() => ({ opacity: still ? 1 : turnShare(at.value, turn) }), [still, turn])
  return <Animated.View style={[{ flexShrink: 1 }, style]}>{children}</Animated.View>
}

// The next lift's plate comes in from the right and stays.
function RollIn({ delay, still, children }: { delay: number; still: boolean; children: ReactNode }) {
  const away = useSharedValue(still ? 0 : 1)
  useEffect(() => {
    if (!still) away.value = withDelay(delay, withTiming(0, { duration: GYM_MOMENT.done.rollMs }))
    // Once, as it arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: GYM_MOMENT.done.rollPx * away.value }, { rotate: `${GYM_MOMENT.done.rollDeg * away.value}deg` }] }))
  return <Animated.View style={[{ flex: 1 }, style]}>{children}</Animated.View>
}

export interface ListRequests extends Omit<SetListActions, 'onTick' | 'onFocusSet'> {}

interface Props {
  /** The workout's number pad (useGymPad). */
  pad: GymPad
  /** The list in place of the plate. */
  list: boolean
  /** A wide window: the plate and the list side by side. */
  wide: boolean
  requests: ListRequests
  /** Said over the foot of the middle: what was just removed, with its Undo. */
  notice: ReactNode
  /** The top line: the whole workout's controls. */
  header: ReactNode
  /** The workout's menu, beside the exercise's name. */
  menu: ReactNode
  /** Between the plate and the list; absent where both are in sight. */
  onView?: () => void
  switcherRef: React.RefObject<PressableInstance | null>
  onSwitcher: () => void
  onFinish: () => void
  onRestLength: () => void
  onNote: () => void
  onSetOptions: (setIdx: number) => void
  /** Which set and exercise are on the plate, for the menu that acts on them. */
  onShown: (setIdx: number, exIdx: number) => void
  announce: (message: string) => void
}

export function ExercisePage({ pad, list, wide, requests, notice, header, menu, onView, switcherRef, onSwitcher, onFinish, onRestLength, onNote, onSetOptions, onShown, announce }: Props) {
  const { t } = useTranslation()
  const rows = useWorkoutSession((s) => s.session?.exercises)
  const looked = useWorkoutSession((s) => s.session?.looked)
  const logged = useWorkoutSession((s) => !!s.session?.logged?.length)
  const exIdx = useWorkoutSession((s) => s.gymExIdx)
  const cursor = useWorkoutSession((s) => s.gymSetIdx)
  const restKey = useWorkoutSession((s) => (s.restExIdx != null && s.restSetIdx != null ? `${s.restExIdx}:${s.restSetIdx}` : null))
  const settings = useSettingsStore((s) => s.settings)
  const unit = weightShort(useDisplayUnit())
  const stage = useSessionLifter()
  const weightTip = useWeightTip(stage)
  const lastTimes = useLastTimes()
  const lookAt = useLookAt()
  const lastKnown = useLastSets((s) => s.known)
  const howTo = useWorkoutSession((s) => s.gymPhase === 'exercise-info')
  // Another lift of today looked at in How to; the workout itself does not move.
  const [pick, setPick] = useState<number | null>(null)
  const pathname = usePathname()
  useEffect(() => { if (!howTo) setPick(null) }, [howTo])
  useEffect(() => {
    // The browser has no such button; its Escape reaches the frame instead.
    // Nor from under a page opened over the workout: that press is the page's.
    if (!howTo || Platform.OS === 'web' || pathname !== '/workouts/active') return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { closeHowTo(); return true })
    return () => sub.remove()
  }, [howTo, pathname])
  const { isDark, colors, accent } = useTheme()
  const ink = PLATE[isDark ? 'dark' : 'light']
  const insets = useSafeAreaInsets()
  const { width, height, fontScale } = useWindowDimensions()
  const { reduced } = useMotion()
  const small = height < SHORT_HEIGHT
  const large = fontScale >= 1.3
  const keys = useFoot(pad)
  const onPhone = useOnPhone()
  // With the keys up, ours or the phone's, the bar and the lines give way to the plate.
  const typing = keys.keys || keys.keyboard
  const drawnKeys = useOwnKeys() && Platform.OS !== 'web'

  // A done set picked to be changed. Held in a ref too: a press reads it before the next render.
  const [edit, setEditState] = useState<{ exIdx: number; setIdx: number } | null>(null)
  const editRef = useRef(edit)
  const setEdit = (next: typeof edit) => { editRef.current = next; setEditState(next) }
  const [landing, setLanding] = useState<Landing | null>(null)
  const lastLog = useRef(0)
  const lastStart = useRef(0)
  // The set whose weight was asked for: pressing again logs it without one.
  const asked = useRef('')
  const [, setAsked] = useState('')
  const askedAt = useRef(0)
  const listRef = useRef<SetListHandle | null>(null)
  // In the list, How to is the plate's page: it has the name, the way out and the other lifts over it.
  const inList = list && !wide
  const listOnly = inList && !howTo
  const resting = useWorkoutSession((s) => s.restEndsAt != null || s.restPausedRemainingMs != null)
  const [linesHeight, setLinesHeight] = useState(0)
  const motion = useGymMotion()
  // Plate and list change places in one short cross-fade; not on arriving, and not with less motion.
  const still = reduced || motion.less
  const toList = useSharedValue(listOnly ? 1 : 0)
  const [fading, setFading] = useState(false)
  const wasList = useRef(listOnly)
  useEffect(() => {
    if (wasList.current === listOnly) return
    wasList.current = listOnly
    if (still) { toList.value = listOnly ? 1 : 0; return }
    setFading(true)
    toList.value = withTiming(listOnly ? 1 : 0, { duration: CROSS_MS })
    const timer = setTimeout(() => setFading(false), CROSS_MS)
    return () => clearTimeout(timer)
  }, [listOnly, still, toList])
  const plateFade = useAnimatedStyle(() => ({ opacity: 1 - toList.value }))
  const listFade = useAnimatedStyle(() => ({ opacity: toList.value }))
  const held = useBests((s) => s.bests)
  // The two earned moments. A best covers the plate for about a second; "best yet" stands where last
  // time did until the next set; an exercise just finished shows the next lift's plate.
  const [moment, setMoment] = useState<{ n: number; best: Best } | null>(null)
  const [bestLine, setBestLine] = useState<{ exIdx: number; text: string } | null>(null)
  const [finished, setFinished] = useState<{ exIdx: number; delay: number } | null>(null)
  const endMoment = useCallback(() => setMoment(null), [])
  const inputsAt = useRef<Partial<Record<SetField, TextInputInstance | null>>>({})
  // A done set picked to be changed, and a weight asked for, belong to the exercise on screen: they
  // are dropped the moment another one is, also by a reorder.
  useEffect(() => useWorkoutSession.subscribe((now, before) => {
    // The pad is about one set: another one on the plate puts it away. What was typed is in the set.
    if (now.gymExIdx !== before.gymExIdx || now.gymSetIdx !== before.gymSetIdx || now.gymPhase !== before.gymPhase) pad.close()
    const id = (s: typeof now) => s.session?.exercises[s.gymExIdx]?.exercise_id
    if (now.gymExIdx === before.gymExIdx && id(now) === id(before)) return
    editRef.current = null
    asked.current = ''
    setEditState(null)
    setAsked('')
    setMoment(null)
    setBestLine(null)
    setFinished(null)
  }), [pad])
  // Another view is another place for the number.
  useEffect(() => () => pad.close(), [list, pad])

  const row = rows?.[exIdx]
  const shown = row ? shownSet(row.sets, cursor, edit?.exIdx === exIdx ? edit.setIdx : null) : null
  const shownIdx = shown?.setIdx ?? -1
  // Just finished: title, plate and menu are the next lift's already. The bar and Undo stay.
  const nextFace = !howTo && finished?.exIdx === exIdx && rows && shown && !shown.editing && !row!.sets[shownIdx] ? nextOpenExercise(rows, exIdx) : -1
  useEffect(() => { onShown(shownIdx, nextFace >= 0 ? nextFace : exIdx) }, [shownIdx, nextFace, exIdx, onShown])
  // Other lifts of today: a swipe, or the name's own actions for a screen reader. In How to it is only
  // looked at.
  const moveRef = useRef<(direction: 1 | -1) => void>(() => {})
  const swipe = useSwipe((direction) => moveRef.current(direction))
  const room = useRef({ seen: 0, content: 0 })
  const [fits, setFits] = useState(true)
  const measure = () => setFits(room.current.content <= room.current.seen + 1)
  // Set below, once there is a row to log: hooks come before the early return.
  const pressRef = useRef<() => void>(() => {})
  // A tick in the list asks its own row's field, also where the plate stands beside it.
  const fromList = useRef(false)
  const goRef = useRef<(i: number, setIdx: number) => void>(() => {})
  const tick = useStableCallback((i: number, setIdx: number) => {
    if (rowsNow()[i]?.sets[setIdx]?.completed) {
      haptic.tap()
      applyRestOnToggle(i, setIdx)
      setMoment(null)
      setBestLine(null)
      setFinished(null)
      return
    }
    // The same checks as the main button: a number still missing is asked for, a hold is started.
    goRef.current(i, setIdx)
    fromList.current = true
    pressRef.current()
    fromList.current = false
  })
  const focusSet = useStableCallback((i: number, setIdx: number) => {
    if (session().gymExIdx !== i || session().gymSetIdx !== setIdx) goRef.current(i, setIdx)
  })
  // The same object for good: a new one would redraw every row on every tick.
  const latest = useRef(requests)
  latest.current = requests
  const [listActions] = useState<SetListActions>(() => ({
    onTick: tick,
    onFocusSet: focusSet,
    onOptions: (i, j) => latest.current.onOptions(i, j),
    menu: (i) => latest.current.menu(i),
    onAddSet: (i) => latest.current.onAddSet(i),
    onRemoveSet: (i, j) => latest.current.onRemoveSet(i, j),
    onNote: (i) => latest.current.onNote(i),
    onHowTo: (i) => latest.current.onHowTo(i),
    onOpen: (i) => latest.current.onOpen(i),
    onAddExercise: () => latest.current.onAddExercise(),
  }))

  if (!rows || !row || !shown) return null

  const set: ActiveSessionSet | undefined = row.sets[shown.setIdx]
  const type = trackingTypeOf(row.exercise)
  const inputs = setInputs(type)
  const askedHere = asked.current === `${exIdx}:${shown.setIdx}`
  const action = actionFor(rows, exIdx, shown, askedHere)
  const group = groupOf(rows, exIdx)
  const ords = setOrdinals(row.sets)
  const done = row.sets.filter((s) => s.completed && !s.is_warmup).length
  // The very first set of a new lifter: typing its weight is not lifting it.
  const veryFirst = stage.guided && !list && !!looked?.includes(row.exercise_id) && !rows.some((r) => r.sets.some((s) => s.completed))
  const setsDone = t('workouts.active.setsDone', { done, count: row.sets.filter((s) => !s.is_warmup).length })
  const here: Step | null = set ? { exIdx, setIdx: shown.setIdx } : null

  const goTo = (i: number, setIdx?: number) => {
    setEdit(null)
    setMoment(null)
    setFinished(null)
    session().setGymState('exercise', i, setIdx ?? cursorSet(rowsNow()[i]?.sets ?? []))
  }

  const select = (step: Step) => {
    const picked = rowsNow()[step.exIdx]?.sets[step.setIdx]
    if (!picked) return
    haptic.select()
    const was = editRef.current
    goTo(step.exIdx, step.setIdx)
    // A second tap on the set being changed puts it back.
    if (picked.completed && !(was?.exIdx === step.exIdx && was.setIdx === step.setIdx)) setEdit(step)
  }

  goRef.current = (i, setIdx) => goTo(i, setIdx)
  const logSet = (i: number, setIdx: number) => {
    Keyboard.dismiss()
    pad.close()
    setMoment(null)
    setBestLine(null)
    setFinished(null)
    const firstOfAll = !rowsNow().some((r) => r.sets.some((s) => s.completed))
    if (applyRestOnToggle(i, setIdx)) return
    const after = rowsNow()
    setHaptic(after[i].sets)
    const now = Date.now()
    const quick = now - lastLog.current < QUICK_MS
    lastLog.current = now
    // The set ladder: an exercise's last set, and the workout's first, fly to the bar.
    const flight = motion.less ? undefined : after[i].sets.every((s) => s.completed) ? 'last' as const : firstOfAll ? 'first' as const : undefined
    setLanding((l) => ({ n: (l?.n ?? 0) + 1, key: `${i}:${setIdx}`, quick, flight, at: now }))
    const to = nextSupersetTarget(after, i, setIdx)
    if (to) session().setGymState('exercise', to.exIdx, to.setIdx)
    const key = `${i}:${setIdx}`
    const best = newBestsOf(session().session, useBests.getState().bests).has(key)
    const over = !to && after[i].sets.every((s) => s.completed)
    const next = over ? nextOpenExercise(after, i) : -1
    if (best) {
      haptic.commit()
      const known = useBests.getState().bests!.find((b) => b.exercise_id === after[i].exercise_id)!.best_set!
      const lifted = savedValues(after[i], after[i].sets[setIdx], unit)
      const value = shortWords(lifted, unit, t)
      const split = lifted.weight && lifted.reps ? { over: plateNumberText(displayWeight(lifted.weight, unit)), under: `× ${lifted.reps}` } : { over: value }
      if (!inList) {
        setMoment((m) => ({ n: (m?.n ?? 0) + 1, best: { ...split, was: t('gym.best.was', { value: shortWords(known, unit, t) }) } }))
        setBestLine({ exIdx: i, text: t('gym.best.line', { value }) })
      }
    }
    // With every exercise in sight there is nothing to press to get to the next one.
    if (next >= 0 && inList) session().setGymState('exercise', next, cursorSet(after[next].sets))
    else if (next >= 0) setFinished({ exIdx: i, delay: best ? GYM_MOMENT.best.holdMs : 0 })
    // What a screen reader hears: the set, the rest it started, and whose turn it is.
    const rest = session().restExIdx === i && session().restSetIdx === setIdx ? session().restDurationSec : null
    announce([
      t('gym.plate.logged', { set: setOrdinalLabel(t, setOrdinals(after[i].sets)[setIdx]), values: savedWords(after[i], after[i].sets[setIdx], unit, t) }),
      best ? t('gym.best.title') : '',
      rest ? t('gym.plate.restNext', { time: restLabel(rest) }) : '',
      to && to.exIdx !== i ? t('gym.superset.next', { name: after[to.exIdx].exercise.name, set: setOrdinalInline(t, setOrdinals(after[to.exIdx].sets)[to.setIdx]) }) : '',
      next >= 0 ? t('gym.done.title', { name: after[i].exercise.name }) : '',
      next >= 0 ? t('gym.plate.next', { name: after[next].exercise.name }) : '',
    ].filter(Boolean).join('. '))
  }

  const startWatch = (i: number, setIdx: number) => {
    session().startSetTimer(i, setIdx)
    announce(t('gym.timer.started'))
  }
  const stopWatch = (i: number, setIdx: number) => {
    session().stopSetTimer(i, setIdx)
    announce(t('gym.timer.stopped', { time: formatDuration(rowsNow()[i]?.sets[setIdx]?.duration ?? 0) }))
  }

  // Reads everything afresh: presses in one frame are one tap, and never log one set twice.
  const press = () => {
    const now = session()
    const all = rowsNow()
    const i = now.gymExIdx
    if (!all[i]) return
    const picked = editRef.current
    const at = shownSet(all[i].sets, now.gymSetIdx, picked?.exIdx === i ? picked.setIdx : null)
    const current = all[i].sets[at.setIdx]
    const key = `${i}:${at.setIdx}`
    const weightAsked = asked.current === key
    // The second tap of a double tap is not the answer to what the first one asked.
    const asking = all[i].sets[at.setIdx]
    if (weightAsked && !(asking?.actual_weight > 0) && Date.now() - askedAt.current < QUICK_MS) return
    const does = actionFor(all, i, at, weightAsked)
    // A tick in the list names its set, so it is always meant.
    const ticked = fromList.current
    const again = Date.now() - Math.max(lastLog.current, lastStart.current) < DOUBLE_MS
    if (again && !ticked && (does === 'log' || does === 'hold' || does === 'next')) return
    // Logging puts How to away: then the plate and the rest are what counts.
    const wasReading = howToOpen()
    if (wasReading) closeHowTo()
    setMoment(null)
    // A tap in the rest starts the set; only the next one says it was done.
    if (does === 'log' && !ticked && restRuns()) {
      lastStart.current = Date.now()
      haptic.tap()
      pad.close()
      now.clearRest()
      announce(t('gym.plate.started', { set: setOrdinalLabel(t, setOrdinals(all[i].sets)[at.setIdx]) }))
      return
    }
    const focus = (field: 'weight' | 'reps') => {
      if (drawnKeys) { pad.open(gymFieldId(i, at.setIdx, field)); return }
      // Once what was under How to is back in sight: a hidden field takes no focus on web.
      if (inList || fromList.current) {
        if (wasReading) setTimeout(() => listRef.current?.focus(i, at.setIdx, field))
        else listRef.current?.focus(i, at.setIdx, field)
        return
      }
      if (wasReading) setTimeout(() => inputsAt.current[field]?.focus())
      else inputsAt.current[field]?.focus()
    }
    if (does !== 'weight' && does !== 'reps') pad.close()
    switch (does) {
      case 'back': setEdit(null); Keyboard.dismiss(); return
      case 'next': {
        haptic.tap()
        const to = nextOpenExercise(all, i)
        // With the next lift's plate up the press goes on to it: the rest before it is over with.
        // The page that shows an exercise first has no plate yet, so the rest counts on there.
        if (peek != null && !lookAt(now, to)) now.clearRest()
        goTo(to)
        return
      }
      // Nor is it an answer to Finish: the last set's button has only just turned into it.
      case 'finish': if (Date.now() - lastLog.current >= QUICK_MS) onFinish(); return
      case 'weight':
        // No number is typed in a guessed unit: the button asks, as a press on the plate does.
        if (!unitKnown(useSettingsStore.getState())) { useUnitAsk.getState().ask(true); return }
        asked.current = key
        askedAt.current = Date.now()
        setAsked(key)
        focus('weight')
        return
      case 'reps': focus('reps'); return
      case 'hold': haptic.commit(); startWatch(i, at.setIdx); return
      case 'stop':
        // A double tap on Start must not log a hold of no time.
        if (Date.now() - (current.timer_started_at ?? 0) < QUICK_MS) return
        stopWatch(i, at.setIdx)
        if (!setInputs(trackingTypeOf(all[i].exercise)).distance) logSet(i, at.setIdx)
        return
      case 'log': logSet(i, at.setIdx)
    }
  }

  pressRef.current = press
  // Enter on a real keyboard is the button.
  pad.action.current = press
  pad.focus.current = (i, setIdx, field) => {
    if (listOnly) listRef.current?.focus(i, setIdx, field)
    else inputsAt.current[field]?.focus()
  }

  const update = (field: SetField, v: number) => writeSetValue(exIdx, shown.setIdx, field, v)

  // From the store, not the render: a held grip steps many times between two renders. An empty
  // number steps from the grey one it is shown as.
  const step = (field: SetField, delta: number) => {
    const s = rowsNow()[exIdx]?.sets[shown.setIdx]
    if (!s) return
    pad.replace()
    const plates = platesFor(settings.weight_unit, useSettingsStore.getState().settings)
    const size = setStep(field, { equipment: row.exercise.equipment, unit, cardio: inputs.distance, plates })
    const by = delta * size
    const from = shownTarget(s)
    const duration = s.duration || from.target_duration || 0
    const distance = s.distance || from.target_distance || 0
    // A run is saved with what has been entered only, so the other half of the pair comes along.
    if (inputs.distance && field === 'duration' && !s.distance && distance) update('distance', distance)
    if (inputs.distance && field === 'distance' && !s.duration && duration) update('duration', duration)
    if (field === 'reps') update(field, Math.round(clampStep(s.actual_reps || s.target_reps, by, { min: 0 })))
    else if (field === 'weight') update(field, clampStep(displayWeight(s.actual_weight || s.target_weight, unit), by, { min: 0, bar: numberRule('weight', { unit, equipment: row.exercise.equipment, plates }).bar }))
    else if (field === 'duration') update(field, Math.min(MAX_DURATION_SECONDS, Math.max(0, duration + by)))
    else update(field, displayToMeters(clampStep(Math.round(metersToDisplay(distance, unit) * 100) / 100, by, { min: 0 }), unit))
  }

  const undo = () => {
    const at = session().undoLast()
    haptic.tap()
    setBestLine(null)
    if (!at) return
    // A removed set comes back where it was, and the person stays on the set they were on.
    if (!at.restored) goTo(at.exIdx, at.setIdx)
    else if (at.exIdx === exIdx && shownIdx >= 0) goTo(exIdx, at.setIdx < shownIdx ? shownIdx + 1 : shownIdx)
    announce(t(at.restored ? 'gym.plate.restored' : 'gym.plate.undone', { set: setOrdinalLabel(t, setOrdinals(rowsNow()[at.exIdx].sets)[at.setIdx]), name: rowsNow()[at.exIdx].exercise.name }))
  }

  const nextIdx = nextOpenExercise(rows, exIdx)
  const peek = nextFace >= 0 && action === 'next' ? nextFace : null
  const face = peek ?? exIdx
  const faceRow = rows[face]
  const faceIdx = peek == null ? shown.setIdx : faceRow.sets.findIndex((s) => !s.completed)
  const faceSet: ActiveSessionSet | undefined = faceRow.sets[faceIdx]
  const faceType = trackingTypeOf(faceRow.exercise)
  const faceInputs = setInputs(faceType)
  const bests = newBestsOf(useWorkoutSession.getState().session, held)
  // After a lift's last set How to shows the one that comes next.
  const upNext = howTo && pick == null && action === 'next'
  const readIdx = !howTo ? face : Math.min(pick ?? (upNext ? nextIdx : exIdx), rows.length - 1)
  const read = rows[readIdx]
  const readTag = memberTag(rows, readIdx)
  const nth = set ? ords[shown.setIdx].ordinal : 0
  // Asked for a weight, and there is none.
  const bare = askedHere && !!set && inputs.weight && !(set.actual_weight > 0) && !(set.target_weight > 0)
  // With the reps already there, the phone's own way does not walk on to them: the button logs.
  const next = onPhone && bare && action === 'log' && inputs.reps ? undefined : keys.next
  const label = ((): string => {
    switch (action) {
      case 'back': {
        const open = row.sets.findIndex((s) => !s.completed)
        return open < 0 ? t('gym.plate.ok') : t('gym.plate.backTo', { set: setOrdinalInline(t, ords[open]) })
      }
      // Its name, plate and numbers are on screen already; the list has no such place for them.
      case 'next': return listOnly ? t('gym.plate.next', { name: shortExerciseName(rows[nextIdx].exercise.name) }) : t('gym.plate.nextExercise')
      case 'finish': return t('gym.plate.finish')
      case 'weight': return t('gym.plate.enterWeight')
      case 'reps': return t('gym.plate.enterReps')
      case 'hold': return t('gym.plate.startHold')
      default:
        if (bare) return t('gym.plate.noWeight')
        if (set?.is_warmup) return t('gym.plate.warmupDone')
        if (inputs.distance && row.sets.length === 1) return t('gym.plate.runDone')
        return t('gym.plate.setDone', { n: nth })
    }
  })()
  // While the rest runs the button starts the set, and looks like it: logging is for afterwards.
  const start = action === 'log' && set ? (set.is_warmup ? t('gym.plate.startWarmup') : t('gym.plate.startSet', { n: nth })) : action === 'hold' ? label : ''
  // With the plate out of sight the button names what it logs.
  const logs = ((): string => {
    if (!howTo || action !== 'log' || !set) return label
    const v = savedValues(row, set, unit)
    const short = v.weight && v.reps ? `${plateNumberText(displayWeight(v.weight, unit))} × ${v.reps}` : savedWords(row, set, unit, t)
    return short ? t('workouts.howTo.logs', { label, values: short }) : label
  })()
  // Never done: said only when what the phone holds about last times can tell.
  const neverDone = lastKnown && !lastTimes[row.exercise_id]
  // Until a working set of it is done: a warm-up, or another plate picked, takes nothing away.
  const firstTime = neverDone && !!set && !set.completed
    && !rows.some((r) => r.exercise_id === row.exercise_id && r.sets.some((s) => s.completed && !s.is_warmup))
  // For a new lifter the first set says one thing at a time, and it is what the button does.
  const goal = set ? set.target_reps || set.actual_reps : 0
  const hold = set?.target_duration ? formatDuration(set.target_duration) : ''
  const hint = ((): Hint | null => {
    if (!stage.guided || !firstTime || !set || set.is_warmup || shown.editing) return null
    if (action === 'weight' || bare) return { title: t('gym.first.heavy'), body: goal ? t('gym.first.light', { count: goal }) : undefined }
    if (action === 'log' && inputs.reps && goal) return { title: t('gym.first.do', { count: goal }) }
    if (action === 'hold' && hold) return { title: t('gym.first.hold', { time: hold }) }
    if (action === 'stop' && hold) return { title: t('gym.first.stop', { time: hold }) }
    return null
  })()
  const say = action === 'next' ? t('gym.plate.next', { name: rows[nextIdx].exercise.name }) : action === 'log' && set ? [label, savedWords(row, set, unit, t)].filter(Boolean).join(', ') : undefined

  // The rest that the next tick will start, for the strip while none runs. In a superset the round's
  // last member says how long, and mid-round none starts.
  const round = set && !set.completed ? roundRest(rows.map((r, i) => (i !== exIdx ? r : { ...r, sets: r.sets.map((s, j) => (j === shown.setIdx ? { ...s, completed: true } : s)) })), exIdx, shown.setIdx) : null
  const restRow = rows[round?.sourceExIdx ?? face]
  const restOn = settings.rest_enabled !== false && set?.timer_started_at == null && (!round || round.rest)
  const nextRest = restOn ? restRow.rest_seconds ?? settings.rest_seconds_default ?? 90 : 0

  const last = faceSet ? lastTimeWords(lastSetFor(lastTimes, faceRow.exercise_id, faceRow.sets, faceIdx, setsBefore(rows, face)), { unit, t }) : null
  const planned = faceSet ? shownTarget(faceSet) : undefined

  // In a superset: who comes after this set, said in the rest's line.
  let then: Then | null = null
  if (group && set && !set.completed) {
    const sim = rows.map((r, i) => (i !== exIdx ? r : { ...r, sets: r.sets.map((s, j) => (j === shown.setIdx ? { ...s, completed: true } : s)) }))
    const to = nextSupersetTarget(sim, exIdx, shown.setIdx)
    if (to) {
      const name = rows[to.exIdx].exercise.name
      const args = { name, set: setOrdinalInline(t, setOrdinals(rows[to.exIdx].sets)[to.setIdx]) }
      then = {
        text: t('gym.plate.then', { name: shortExerciseName(name) }),
        label: round?.rest && nextRest > 0 ? t('gym.superset.thenRest', { ...args, rest: formatDuration(nextRest) }) : t('gym.superset.thenStraight', args),
      }
    }
  }
  const effort = faceSet && faceInputs.distance ? sessionSetEffort(faceSet, faceType) : null
  const pace = effort ? paceLabel(effort.distance ?? 0, effort.duration ?? 0, unit) : ''

  const hollow = (): ReactNode => {
    if (action === 'next') {
      const nextRow = rows[nextIdx]
      const first = nextRow.sets.find((s) => !s.completed)
      const inNext = setInputs(trackingTypeOf(nextRow.exercise))
      const parts = first ? [
        inNext.weight && (first.actual_weight || first.target_weight) > 0 ? plateNumberText(displayWeight(first.actual_weight || first.target_weight, unit)) : '',
        inNext.reps && (first.actual_reps || first.target_reps) > 0 ? String(first.actual_reps || first.target_reps) : '',
      ].filter(Boolean) : []
      return <HollowPlate title={shortExerciseName(nextRow.exercise.name)} value={parts.join(' × ')} />
    }
    return <HollowPlate title={t('gym.plate.allDone')} />
  }
  const best = !set && peek == null ? bestSet(row.sets.filter((s) => s.completed).map((s) => ({ ...savedValues(row, s, unit), is_warmup: s.is_warmup })), type) : null

  // A done set on the plate to be changed has its own row.
  const acts: Act[] = shown.editing && set ? [
    { id: 'notDone', label: t('gym.plate.notDone'), icon: Undo2, onPress: () => { applyRestOnToggle(exIdx, shown.setIdx); haptic.tap(); goTo(exIdx, shown.setIdx) } },
    { id: 'warmup', label: t('gym.plate.warmup'), icon: Flame, selected: !!set.is_warmup, onPress: () => { haptic.select(); session().setWarmup(exIdx, shown.setIdx, !set.is_warmup) } },
    { id: 'effort', label: t('gym.plate.effort'), say: t('gym.menu.effort'), icon: Gauge, selected: !!set.rpe, onPress: () => onSetOptions(shown.setIdx) },
    { id: 'remove', label: t('gym.plate.remove'), icon: Trash2, disabled: row.sets.length < 2, onPress: () => { setEdit(null); session().removeSet(exIdx, shown.setIdx) } },
  ] : []
  const actionRow = acts.length ? <ActionRow acts={acts} wrap={large} plain={width < 360} /> : null

  const move = (direction: 1 | -1) => {
    if (rows.length < 2) return
    haptic.select()
    if (howTo) setPick((readIdx + direction + rows.length) % rows.length)
    // Back from the next lift's plate opens the one just finished again.
    else if (peek != null && direction < 0) setFinished(null)
    else goTo((face + direction + rows.length) % rows.length)
  }
  moveRef.current = move
  // Anywhere between the header and the foot row; the list has nothing to swipe between.
  const swipeOnPlate = listOnly ? {} : swipe
  const moves = rows.length > 1 ? [
    { name: 'previous', label: t('gym.plate.previousExercise') },
    { name: 'next', label: t('gym.plate.nextExercise') },
  ] : []

  // The bar is this lift's, also while the next one's plate is up: a set added there reopens it.
  const addSet = () => { haptic.tap(); session().addSet(exIdx); if (peek != null) goTo(exIdx) }
  const removeSpare = (setIdx: number) => {
    haptic.tap()
    pad.close()
    setEdit(null)
    announce(t('gym.set.removed', { set: setOrdinalLabel(t, ords[setIdx]) }))
    session().removeSet(exIdx, setIdx)
  }
  const toggleHowTo = () => {
    if (howTo) { closeHowTo(); return }
    if (peek != null) goTo(face)
    openHowTo()
    announce(t('workouts.howTo.label', { name: faceRow.exercise.name }))
  }

  const came = peek != null ? againstLast(row, lastTimes[row.exercise_id]?.sets) : null

  // Pounds or kilos stands by the weight while it is typed, until there is a last time in one of them.
  const keepNumber = () => {
    const was = displayWeight(set?.actual_weight ?? 0, unit)
    if (was > 0) update('weight', was)
  }
  const unitSwitch = keys.at === gymFieldId(exIdx, shownIdx, 'weight') && !last && unit ? <UnitSwitch onSwitched={keepNumber} /> : null
  // A new lifter keeps the movement in sight in every state, also while typing and resting.
  const howToButton = (
    <Pressable
      testID="gym-how-to-button"
      onPress={toggleHowTo}
      accessibilityRole={WEB_BUTTON}
      accessibilityLabel={t(howTo ? 'common.close' : 'gym.plate.howTo')}
      accessibilityState={{ expanded: howTo }}
      {...(Platform.OS === 'web' ? { 'aria-expanded': howTo } : {})}
      className={`h-[44px] w-[44px] items-center justify-center active:opacity-60 ${stage.guided && !howTo ? '' : 'rounded-full'} ${howTo ? 'bg-tx-primary' : ''} ${interactive('hover:opacity-70')}`}
    >
      {stage.guided && !howTo
        ? <ExerciseImage sky exercise={faceRow.exercise} url={faceRow.exercise.image_url} photo={{ exerciseId: faceRow.exercise_id, photoId: faceRow.exercise.photo_id }} fallback={<EquipmentTile exercise={faceRow.exercise} size={44} />} />
        : howTo ? <X size={22} color={colors.txInverse} strokeWidth={2.4} /> : <About size={23} color={colors.txSecondary} strokeWidth={2.1} />}
    </Pressable>
  )

  // A superset's lifts take turns up here every set: one size for all of them, and room for the longest,
  // or the page would jump with each.
  const readGroup = groupOf(rows, readIdx)
  const names = (readGroup ? rows.slice(readGroup.start, readGroup.end + 1) : [read]).map((r) => shortExerciseName(r.exercise.name).length)
  const longest = Math.max(...names)
  // On the shortest phones a superset gives its plate the room: a smaller name, and no letter by it.
  const tight = !!readGroup && height < TINY_HEIGHT
  const titleSize = tight ? 18 : longest > 26 ? 21 : longest > 18 || small || readGroup ? 23 : 29
  const twoLines = !!readGroup && longest * titleSize * 0.56 > width - 40 - 88 - (tight ? 0 : 32)

  const title = (
      <View className="px-5">
        {/* The menu's dots stand in the middle of their box; a picture at the end fills its own. */}
        <View className="min-h-[44px] flex-row items-center" style={{ marginRight: typing ? 0 : -10 }}>
          <Pressable
            ref={switcherRef}
            testID="gym-exercise-switcher"
            onPress={onSwitcher}
            accessibilityRole="button"
            accessibilityActions={moves}
            onAccessibilityAction={(e) => move(e.nativeEvent.actionName === 'next' ? 1 : -1)}
            accessibilityLabel={[t('gym.exercises.switcher', { current: readIdx + 1, total: rows.length, name: read.exercise.name }), ...(group && readIdx === exIdx ? [t('workouts.superset.position', { letter: group.letter, position: exIdx - group.start + 1, total: group.end - group.start + 1 })] : []), ...(upNext ? [t('workouts.howTo.next')] : []), muscleLabel(read.exercise.muscle_group), ...(readIdx === exIdx ? [setsDone] : [])].join(', ')}
            className="min-h-[44px] min-w-0 flex-1 flex-row items-center gap-2 active:opacity-60"
            style={twoLines && !typing ? { minHeight: tight ? 46 : 60 } : undefined}
          >
            <ComesIn id={readIdx} still={!readGroup || motion.less}>
              <Text numberOfLines={2} maxFontSizeMultiplier={1.4} className="font-display text-tx-primary" style={{ fontSize: titleSize }}>{shortExerciseName(read.exercise.name)}</Text>
            </ComesIn>
            {(readTag && !tight) || upNext ? (
              <View className="min-w-6 items-center rounded-full bg-tx-primary px-2 py-0.5" style={readGroup && !upNext ? { backgroundColor: MEMBER[isDark ? 'dark' : 'light'][plateColour(rows, readIdx, false) === 'blue' ? 'blue' : 'bright'] } : undefined}><Text className="font-sans-bold text-sm text-tx-inverse">{upNext ? t('workouts.howTo.next') : readTag}</Text></View>
            ) : null}
          </Pressable>
          {/* While typing, last time stands where the two icons were. */}
          {typing && last ? <Text testID="last-time" numberOfLines={2} maxFontSizeMultiplier={1.4} accessibilityLabel={last.label} className={`shrink text-right font-sans-semibold text-base ${stage.guided ? 'pr-2.5' : ''}`} style={{ color: ink.quiet, fontVariant: ['tabular-nums'] }}>{last.text}</Text> : null}
          {unitSwitch}
          {typing && !stage.guided ? null : howToButton}
          {typing ? null : menu}
        </View>
        {typing ? null : <SupersetLine rows={rows} exIdx={readIdx} onOpen={(i) => { haptic.select(); if (howTo) setPick(i); else goTo(i) }} />}
        {row.notes && !howTo && !typing && peek == null ? (
          <Pressable onPress={onNote} accessibilityRole="button" accessibilityLabel={`${t('gym.plate.note')}: ${row.notes}`} className="min-h-[44px] justify-center">
            <AppText variant="caption" color="secondary" numberOfLines={1}>{row.notes}</AppText>
          </Pressable>
        ) : null}
      </View>
  )

  const plate = set ? null : peek == null ? hollow() : null
  const setPlate = faceSet ? (
    <SetPlate
      type={faceType}
      colour={plateColour(rows, face, faceSet.is_warmup)}
      unit={unit}
      value={{ weight: displayWeight(faceSet.actual_weight, unit), reps: faceSet.actual_reps, duration: faceSet.duration, distance: faceSet.distance }}
      targets={{
        reps: faceSet.target_reps > 0 ? String(faceSet.target_reps) : undefined,
        weight: faceSet.target_weight > 0 ? String(displayWeight(faceSet.target_weight, unit)) : undefined,
        duration: planned?.target_duration ? formatDuration(planned.target_duration) : undefined,
        distance: planned?.target_distance ? String(Math.round(metersToDisplay(planned.target_distance, unit) * 100) / 100) : undefined,
      }}
      targetSeconds={faceSet.target_duration}
      runningSince={faceSet.timer_started_at}
      onType={update}
      onStep={step}
      resetKey={stepKey({ exIdx: face, setIdx: faceIdx })}
      inputRef={(field, r) => { inputsAt.current[field] = r }}
      padRow={peek == null ? `${face}:${faceIdx}` : undefined}
      compact={typing || height < TINY_HEIGHT}
      landing={peek == null ? landing : null}
      onHold={session().holdSaves}
      member={group && peek == null ? { group: group.start, exIdx, behind: plateColour(rows, exIdx < group.end ? exIdx + 1 : group.start, false), alone: typing } : undefined}
      added={!needsWeight(faceRow.exercise)}
      each={holdsTwoDumbbells(faceRow.exercise)}
      // A hold stopped by mistake goes on from here; the main button only logs what it has.
      watch={peek == null && !faceSet.completed && (faceInputs.distance || (faceInputs.duration && !!faceSet.duration && faceSet.timer_started_at == null)) ? {
        running: faceSet.timer_started_at != null,
        onStart: () => startWatch(exIdx, shown.setIdx),
        onStop: () => stopWatch(exIdx, shown.setIdx),
      } : undefined}
      rim={<Rim holdSince={peek == null ? faceSet.timer_started_at : undefined} holdBase={faceSet.duration} holdTarget={faceSet.target_duration} />}
    />
  ) : null

  const listView = <SetList ref={listRef} unit={unit} actions={listActions} />

  // Under the bar: which set this is, and what there is to beat.
  const place = (): string => {
    if (peek != null || !set) return peek != null ? '' : setsDone
    const o = ords[shown.setIdx]
    const round = o.warmup ? null : roundOf(rows, exIdx, shown.setIdx)
    if (round) return t('workouts.superset.round', round)
    return o.warmup ? setOrdinalLabel(t, o) : t('gym.plate.setOf', { n: o.ordinal, total: row.sets.filter((s) => !s.is_warmup).length })
  }
  const bestNow = bestLine?.exIdx === exIdx ? bestLine.text : ''
  const placeText = (
    <Text testID="gym-set-of" numberOfLines={1} maxFontSizeMultiplier={1.6} className="font-sans-bold text-base" style={{ color: ink.text, fontVariant: ['tabular-nums'] }}>{place()}</Text>
  )
  // Two lines' height in every state, so what stands under it stays put.
  const setLine = typing ? null : (
    <View testID="gym-info-line" className={`${group && height < TINY_HEIGHT ? 'min-h-6' : 'min-h-12'} flex-row content-center items-center justify-between gap-x-3 ${large ? 'flex-wrap' : ''}`}>
      {placeText}
      <View testID="gym-last-time" className="min-w-0 shrink grow items-end">
        {pace ? <Text className="text-right font-sans-semibold text-base" style={{ color: ink.quiet, fontVariant: ['tabular-nums'] }}>{pace}</Text> : null}
        {bestNow ? <Text testID="gym-best-line" numberOfLines={2} maxFontSizeMultiplier={1.6} className="text-right font-sans-bold text-base" style={{ color: accent, fontVariant: ['tabular-nums'] }}>{bestNow}</Text> : null}
        {last && !bestNow ? <Text testID="last-time" numberOfLines={2} maxFontSizeMultiplier={1.6} accessibilityLabel={last.label} className="text-right font-sans-semibold text-base" style={{ color: ink.quiet, fontVariant: ['tabular-nums'] }}>{last.text}</Text> : null}
      </View>
    </View>
  )

  const howToSheet = (
        <Animated.View
          testID="gym-how-to"
          accessibilityLabel={t('workouts.howTo.label', { name: read.exercise.name })}
          role="group"
          entering={reduced ? FadeIn.duration(DURATION.fast) : SlideInDown.duration(DURATION.slow).easing(EASING.enter)}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        >
          <HowTo key={read.exercise_id} exercise={read.exercise} onClose={closeHowTo} editable />
        </Animated.View>
      
  )

  // The one place under the plate holds one thing: what can be done to a done set picked, else the
  // running rest, else the card for a lift never done, else the rest's quiet line.
  const nextWords = (i: number) => t('gym.plate.next', { name: shortExerciseName(rows[i].exercise.name) })
  // The rest after an exercise's last set, or a superset's, says what it leads to.
  const restEx = restKey ? Number(restKey.split(':')[0]) : -1
  const restGroup = restEx >= 0 ? groupOf(rows, restEx) : null
  const restOver = restEx >= 0 && rows.slice(restGroup?.start ?? restEx, (restGroup?.end ?? restEx) + 1).every((r) => exerciseDone(r.sets))
  const afterRest = restOver ? nextOpenExercise(rows, restGroup?.end ?? restEx) : -1
  // The strip does not say a lift that is on screen already: the next one's, or the one being done.
  const said = (i: number) => (action === 'next' && i === nextIdx) || i === face
  // Gone to another lift with sets to do: that one is what comes next, and it is on screen.
  const elsewhere = restEx >= 0 && (face < (restGroup?.start ?? restEx) || face > (restGroup?.end ?? restEx)) && !exerciseDone(rows[face].sets)
  const restNext = afterRest >= 0 && !said(afterRest) && !elsewhere ? nextWords(afterRest) : ''
  const restStrip = (
    <RestStrip
      next={nextRest}
      small={small}
      off={restOn && restRow.rest_seconds === 0}
      onLength={peek == null ? onRestLength : undefined}
      then={then}
      upNext={restNext}
      overWords={restNext || (set ? place() : nextIdx >= 0 && !said(nextIdx) ? nextWords(nextIdx) : '')}
      announce={announce}
    />
  )
  const card = hint ? <FirstSet hint={hint} /> : firstTime
    ? <FirstTime exercise={row.exercise} weighted={inputs.weight && needsWeight(row.exercise)} small={small} onPress={openHowTo} />
    : weightTip(row) && set && !neverDone ? <WeightTip tight /> : best ? (
      <Text testID="gym-exercise-best" numberOfLines={2} maxFontSizeMultiplier={1.6} className="text-center font-sans-semibold text-base" style={{ color: accent }}>{`${shortExerciseName(row.exercise.name)}: ${formatSet(best, { unit, t })}`}</Text>
    ) : null
  const inSlot = howTo || listOnly ? restStrip : actionRow ?? (!resting && card ? card : restStrip)

  const slotHeight = large ? LARGE_SLOT : height < TINY_HEIGHT && !stage.guided ? TINY_SLOT : SLOT

  const column = (
    <>
      {title}
      {/* Clipped only when something has to be: with nothing to scroll the plate's shadow may fall
          past the edge instead of ending in a line, on the screen or on Android. */}
      <View className="flex-1" style={fits ? undefined : { overflow: 'hidden' }}>
      {/* Everything above the slot gives way: at large text or with the keyboard up it scrolls.
          Under How to it keeps its place, unseen and out of reach. */}
      <View
        testID="gym-plate-area"
        className="flex-1"
        style={howTo ? (Platform.OS === 'web' ? { visibility: 'hidden' } as object : { opacity: 0 }) : undefined}
        // A tap beside the numbers and the grips puts the keys away.
        // In a browser a number is a field and claims no touch: the keys would go, the plate move under the
        // finger and the tap land on the other number.
        onStartShouldSetResponder={(e) => keys.keys && (e.nativeEvent.target as unknown as { tagName?: string } | null)?.tagName !== 'INPUT'}
        onResponderRelease={() => pad.close()}
        pointerEvents={howTo ? 'none' : 'auto'}
        aria-hidden={howTo}
        accessibilityElementsHidden={howTo}
        importantForAccessibility={howTo ? 'no-hide-descendants' : 'auto'}
      >
      <ScrollView
        className="flex-1"
        style={fits ? { overflow: 'visible' } : undefined}
        onLayout={(e) => { room.current.seen = e.nativeEvent.layout.height; measure() }}
        onContentSizeChange={(_w, h) => { room.current.content = h; measure() }}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 20 }}
        keyboardShouldPersistTaps="handled"
      >
        {typing ? null : (
          <SetBar
            rows={rows}
            exIdx={exIdx}
            current={here}
            editing={shown.editing}
            restingKey={restKey}
            landing={landing}
            small={small}
            onSelect={select}
            onAdd={addSet}
            onRemove={removeSpare}
            bests={bests}
            closed={peek != null ? {
              title: t('gym.done.title', { name: shortExerciseName(row.exercise.name) }),
              value: came ? shortWords({ ...came.top, duration: 0, distance: 0 }, unit, t) : '',
              than: came ? thanLast(came, unit, t) : '',
              delay: finished!.delay,
              still: motion.less,
              onOpen: () => setFinished(null),
            } : undefined}
          />
        )}
        {setLine}
        <View className="flex-1">
          {peek != null ? (
            // The whole plate goes on, as the button does: its grips are the next set's, not yet in hand.
            // Laid over them rather than around: on web a button cannot hold buttons.
            <View className="flex-1">
              <View className="flex-1" pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <RollIn key={face} delay={finished!.delay} still={motion.less}>{setPlate}</RollIn>
              </View>
              <Pressable testID="gym-next-plate" onPress={press} accessibilityRole={WEB_BUTTON} accessibilityLabel={say} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
            </View>
          ) : setPlate ?? plate}
          {moment ? <BestMoment key={moment.n} best={moment.best} less={motion.less} onDone={endMoment} /> : null}
        </View>
      </ScrollView>
      </View>
      {howTo ? <View className="absolute inset-x-0 top-0 overflow-hidden" style={{ bottom: resting ? 0 : -slotHeight }}>{howToSheet}</View> : null}
      </View>
    </>
  )

  // Smaller at large text, where the button needs the room.
  const knob = large ? 48 : small ? 56 : 62
  const typed = veryFirst && keys.away
  const foot = (
      <View className="px-5" style={{ paddingTop: keys.keys ? 8 : 0, paddingBottom: keys.keyboard ? 8 : insets.bottom + 14 }}>
        {/* One row, the same in every state, so the main button never moves. */}
        <View testID="gym-foot" className="flex-row items-center" style={{ gap: 10 }}>
          {keys.away ? <PutAway pad={pad} size={knob} /> : <RoundButton testID="gym-undo" label={t('gym.plate.undo')} icon={Back} size={knob} disabled={!logged} onPress={undo} />}
          <View className="min-w-0 flex-1">
            <WorkoutButton
              rest={start && !typed && !next ? { label: start, say: [start, savedWords(row, set!, unit, t)].filter(Boolean).join(', ') } : undefined}
              // The set is still to be done: with the keys up the first one is not logged by its button.
              label={typed ? t('gym.plate.ok') : next ?? logs}
              say={typed ? t('gym.plate.ok') : next ?? say}
              small={small}
              onPress={typed ? () => putAway(pad) : next ? () => { pad.next() } : press}
              hold={action === 'stop' ? { since: set!.timer_started_at!, base: set!.duration, target: set!.target_duration } : undefined}
            />
          </View>
          {onView && !keys.away ? <RoundButton testID="gym-view" label={t(list ? 'gym.view.plate' : 'gym.view.list')} icon={list ? OnePlate : Sets} size={knob} onPress={onView} /> : null}
        </View>
      </View>
  )

  // Between the plate and the foot row: what was removed, and the one place under the plate. In the
  // list and under How to it stands there only while resting; with no rest they take its room.
  const hideSlot = (listOnly || howTo) && !resting
  // The list lies over them, so while something was removed they are lifted above it.
  const lines = typing ? <View>{notice}</View> : (
    <View className={notice ? 'z-10' : ''} style={LET_THROUGH} onLayout={(e) => setLinesHeight(e.nativeEvent.layout.height)}>
      <View>{notice}</View>
      {/* The actions may take a second line at large text, so their room grows rather than cut it. */}
      <View testID="gym-slot" className="justify-center px-5" style={[inSlot === actionRow ? { minHeight: slotHeight } : { height: slotHeight }, hideSlot ? UNSEEN : null]} {...outOfReach(hideSlot)}>
        {inSlot}
      </View>
    </View>
  )

  // The same top line and button row either way: switching changes only what is between them. The
  // plate stays where it is under the list, so it is there, at its size, when it is asked for.
  const middle = (
    <View testID="gym-swipe" className="flex-1" style={NO_SELECT} {...swipeOnPlate}>
      <Animated.View testID="gym-plate-page" style={[{ flex: 1 }, plateFade, listOnly && !fading ? GONE : null]} pointerEvents={listOnly ? 'none' : 'auto'} {...outOfReach(listOnly)}>
        {column}
      </Animated.View>
      {lines}
      {!wide && (list || fading) ? (
        <Animated.View testID="gym-list-page" style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: resting && !typing ? linesHeight : 0 }, listFade]} pointerEvents={listOnly ? 'auto' : 'none'} {...outOfReach(!listOnly)}>
          {listView}
        </Animated.View>
      ) : null}
    </View>
  )

  return (
    <KeyboardAvoid fullBleed>
      {typing && height < TINY_HEIGHT ? null : header}
      {wide ? (
        <View className="flex-1 flex-row">
          <View className="min-w-0 flex-1">
            {middle}
            <PadKeys pad={pad} />
            {foot}
          </View>
          <View className="w-[440px] pt-2">{listView}</View>
        </View>
      ) : (
        <>
          {middle}
          <PadKeys pad={pad} />
          {foot}
        </>
      )}
    </KeyboardAvoid>
  )
}
