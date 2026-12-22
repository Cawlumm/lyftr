import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { TFunction } from 'i18next'
import { BackHandler, Keyboard, Platform, Pressable, ScrollView, Text, View, useWindowDimensions, type PressableInstance, type TextInputInstance } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { FadeIn, SlideInDown } from 'react-native-reanimated'
import {
  bestSet, unitKnown, clampStep, displayToLbs, displayToMeters, displayWeight, formatDuration, groupOf, MAX_DURATION_SECONDS,
  formatSet, lastSetFor, lastTimeWords, nextOpenExercise, cursorSet, restLabel, sessionSetEffort, metersToDisplay, nextSupersetTarget, paceLabel, roundRest, setInputs, setOrdinals, setsBefore, setStep, shownTarget, trackingTypeOf, useTranslation,
  needsWeight, weightShort, type ActiveSessionExercise, type ActiveSessionSet, type SetValues,
} from '@lyftr/shared'
import { AppText } from '../../ui'
import { KeyboardAvoid, useKeyboardUp } from '../../ui/KeyboardAvoid'
import { ChevronDown, ChevronLeft, ChevronRight, Flame, Gauge, Info, Plus, Repeat, Trash2, Undo2 } from '../../ui/icons'
import { WEB_BUTTON, interactive } from '../../ui/interaction'
import { PLATE } from '../../ui/objects/hues'
import { useTheme } from '../../../theme/useTheme'
import { DURATION, EASING } from '../../../theme/motion'
import { useMotion } from '../../../lib/useMotion'
import { useLastSets, useSettingsStore, useWorkoutSession } from '../../../lib/lyftr'
import { useDisplayUnit, useUnitAsk } from '../../../lib/useUnitKnown'
import { useLastTimes } from '../../../lib/useLastTime'
import { useSessionLifter, useWeightTip } from '../../../lib/useSessionLifter'
import { applyRestOnToggle } from '../../../lib/restOnSetToggle'
import { haptic } from '../../../lib/haptics'
import { muscleLabel } from '../../../utils/exerciseUtils'
import { setHaptic } from '../setMotion'
import { WeightTip } from '../HowToCard'
import { HowTo } from '../HowTo'
import { FirstTime } from './FirstTime'
import { setOrdinalInline, setOrdinalLabel } from '../SetOptionsSheet'
import type { SetField } from '../SetFields'
import { HollowPlate, SetPlate, plateNumberText } from './SetPlate'
import { SetBar, stepKey, type Landing } from './SetBar'
import { RestStrip, Rim } from './RestStrip'
import { MainButton } from './MainButton'
import { ActionRow, type Act } from './ActionRow'
import { actionFor, memberTag, plateColour, shownSet, type Step } from './model'

// Two sets logged within this are one breath: the plate is simply on the bar.
const QUICK_MS = 700
// Under this a phone gets the smaller bar, strip and button.
const SHORT_HEIGHT = 760

const session = () => useWorkoutSession.getState()
const rowsNow = () => session().session?.exercises ?? []
// How to lies over the plate; the set and its numbers stay where they were.
const openHowTo = () => session().setGymState('exercise-info', session().gymExIdx, session().gymSetIdx)
const closeHowTo = () => session().setGymState('exercise', session().gymExIdx, session().gymSetIdx)
const howToOpen = () => session().gymPhase === 'exercise-info'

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

interface Props {
  /** The top line: the whole workout's controls. */
  header: ReactNode
  switcherRef: React.RefObject<PressableInstance | null>
  onSwitcher: () => void
  onFinish: () => void
  onRestLength: () => void
  onSwap: () => void
  onNote: () => void
  onSetOptions: (setIdx: number) => void
  /** Which set is on the plate, for the menu that acts on it. */
  onShown: (setIdx: number) => void
  announce: (message: string) => void
}

export function ExercisePage({ header, switcherRef, onSwitcher, onFinish, onRestLength, onSwap, onNote, onSetOptions, onShown, announce }: Props) {
  const { t } = useTranslation()
  const rows = useWorkoutSession((s) => s.session?.exercises)
  const logged = useWorkoutSession((s) => !!s.session?.logged?.length)
  const exIdx = useWorkoutSession((s) => s.gymExIdx)
  const cursor = useWorkoutSession((s) => s.gymSetIdx)
  const restKey = useWorkoutSession((s) => (s.restExIdx != null && s.restSetIdx != null ? `${s.restExIdx}:${s.restSetIdx}` : null))
  const settings = useSettingsStore((s) => s.settings)
  const unit = weightShort(useDisplayUnit())
  const stage = useSessionLifter()
  const weightTip = useWeightTip(stage)
  const lastTimes = useLastTimes()
  const lastKnown = useLastSets((s) => s.known)
  const howTo = useWorkoutSession((s) => s.gymPhase === 'exercise-info')
  // Another lift of today looked at in How to; the workout itself does not move.
  const [pick, setPick] = useState<number | null>(null)
  useEffect(() => { if (!howTo) setPick(null) }, [howTo])
  useEffect(() => {
    // The browser has no such button; its Escape reaches the frame instead.
    if (!howTo || Platform.OS === 'web') return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { closeHowTo(); return true })
    return () => sub.remove()
  }, [howTo])
  const { isDark, colors, accent } = useTheme()
  const ink = PLATE[isDark ? 'dark' : 'light']
  const insets = useSafeAreaInsets()
  const { height, fontScale } = useWindowDimensions()
  const { reduced } = useMotion()
  const small = height < SHORT_HEIGHT
  const large = fontScale >= 1.3
  const typing = useKeyboardUp()

  // A done set picked to be changed. Held in a ref too: a press reads it before the next render.
  const [edit, setEditState] = useState<{ exIdx: number; setIdx: number } | null>(null)
  const editRef = useRef(edit)
  const setEdit = (next: typeof edit) => { editRef.current = next; setEditState(next) }
  const [landing, setLanding] = useState<Landing | null>(null)
  const lastLog = useRef(0)
  // The set whose weight was asked for: pressing again logs it without one.
  const asked = useRef('')
  const [, setAsked] = useState('')
  const askedAt = useRef(0)
  const weightInput = useRef<TextInputInstance | null>(null)
  const repsInput = useRef<TextInputInstance | null>(null)
  // A done set picked to be changed, and a weight asked for, belong to the exercise on screen: they
  // are dropped the moment another one is, also by a reorder.
  useEffect(() => useWorkoutSession.subscribe((now, before) => {
    const id = (s: typeof now) => s.session?.exercises[s.gymExIdx]?.exercise_id
    if (now.gymExIdx === before.gymExIdx && id(now) === id(before)) return
    editRef.current = null
    asked.current = ''
    setEditState(null)
    setAsked('')
  }), [])

  const row = rows?.[exIdx]
  const shown = row ? shownSet(row.sets, cursor, edit?.exIdx === exIdx ? edit.setIdx : null) : null
  const shownIdx = shown?.setIdx ?? -1
  useEffect(() => { onShown(shownIdx) }, [shownIdx, onShown])
  if (!rows || !row || !shown) return null

  const set: ActiveSessionSet | undefined = row.sets[shown.setIdx]
  const type = trackingTypeOf(row.exercise)
  const inputs = setInputs(type)
  const askedHere = asked.current === `${exIdx}:${shown.setIdx}`
  const action = actionFor(rows, exIdx, shown, askedHere)
  const group = groupOf(rows, exIdx)
  const tag = memberTag(rows, exIdx)
  const ords = setOrdinals(row.sets)
  const done = row.sets.filter((s) => s.completed && !s.is_warmup).length
  const setsDone = t('workouts.active.setsDone', { done, count: row.sets.filter((s) => !s.is_warmup).length })
  const here: Step | null = set ? { exIdx, setIdx: shown.setIdx } : null

  const goTo = (i: number, setIdx?: number) => {
    setEdit(null)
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

  const logSet = (i: number, setIdx: number) => {
    Keyboard.dismiss()
    const firstOfAll = !rowsNow().some((r) => r.sets.some((s) => s.completed))
    if (applyRestOnToggle(i, setIdx)) return
    // Logging ends the rest that was running, also mid-round in a superset, where none starts.
    if (session().restExIdx !== i || session().restSetIdx !== setIdx) session().clearRest()
    const after = rowsNow()
    setHaptic(after[i].sets)
    const now = Date.now()
    const quick = now - lastLog.current < QUICK_MS
    lastLog.current = now
    // The set ladder: an exercise's last set, and the workout's first, fly to the bar.
    const flight = after[i].sets.every((s) => s.completed) ? 'last' as const : firstOfAll ? 'first' as const : undefined
    setLanding((l) => ({ n: (l?.n ?? 0) + 1, key: `${i}:${setIdx}`, quick, flight }))
    const to = nextSupersetTarget(after, i, setIdx)
    if (to) session().setGymState('exercise', to.exIdx, to.setIdx)
    // What a screen reader hears: the set, the rest it started, and whose turn it is.
    const rest = session().restExIdx === i && session().restSetIdx === setIdx ? session().restDurationSec : null
    announce([
      t('gym.plate.logged', { set: setOrdinalLabel(t, setOrdinals(after[i].sets)[setIdx]), values: savedWords(after[i], after[i].sets[setIdx], unit, t) }),
      rest ? t('gym.plate.restNext', { time: restLabel(rest) }) : '',
      to && to.exIdx !== i ? t('gym.superset.next', { name: after[to.exIdx].exercise.name, set: setOrdinalInline(t, setOrdinals(after[to.exIdx].sets)[to.setIdx]) }) : '',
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

  // Reads everything afresh: eight presses in one frame are eight sets, never one set eight times.
  const press = () => {
    const now = session()
    const all = rowsNow()
    const i = now.gymExIdx
    if (!all[i]) return
    // Logging puts How to away: then the plate and the rest are what counts.
    const wasReading = howToOpen()
    if (wasReading) closeHowTo()
    const picked = editRef.current
    const at = shownSet(all[i].sets, now.gymSetIdx, picked?.exIdx === i ? picked.setIdx : null)
    const current = all[i].sets[at.setIdx]
    const key = `${i}:${at.setIdx}`
    const weightAsked = asked.current === key
    // The second tap of a double tap is not the answer to what the first one asked.
    const asking = all[i].sets[at.setIdx]
    if (weightAsked && !(asking?.actual_weight > 0) && Date.now() - askedAt.current < QUICK_MS) return
    const focus = (input: typeof weightInput) => {
      // Once the plate is back in sight: a hidden field takes no focus on web.
      if (wasReading) setTimeout(() => input.current?.focus())
      else input.current?.focus()
    }
    switch (actionFor(all, i, at, weightAsked)) {
      case 'back': setEdit(null); Keyboard.dismiss(); return
      case 'next': haptic.tap(); goTo(nextOpenExercise(all, i)); return
      case 'finish': onFinish(); return
      case 'weight':
        // No number is typed in a guessed unit: the button asks, as a press on the plate does.
        if (!unitKnown(useSettingsStore.getState())) { useUnitAsk.getState().ask(true); return }
        asked.current = key
        askedAt.current = Date.now()
        setAsked(key)
        focus(weightInput)
        return
      case 'reps': focus(repsInput); return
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

  const update = (field: SetField, v: number) => {
    const i = exIdx
    const setIdx = shown.setIdx
    if (field === 'reps') session().updateSet(i, setIdx, 'actual_reps', v)
    else if (field === 'weight') session().updateSet(i, setIdx, 'actual_weight', displayToLbs(v, settings.weight_unit))
    else session().updateSet(i, setIdx, field, v)
  }

  // From the store, not the render: a held grip steps many times between two renders. An empty
  // number steps from the grey one it is shown as.
  const step = (field: SetField, delta: number) => {
    const s = rowsNow()[exIdx]?.sets[shown.setIdx]
    if (!s) return
    const size = setStep(field, { equipment: row.exercise.equipment, unit, cardio: inputs.distance })
    const by = delta * size
    const from = shownTarget(s)
    const duration = s.duration || from.target_duration || 0
    const distance = s.distance || from.target_distance || 0
    // A run is saved with what has been entered only, so the other half of the pair comes along.
    if (inputs.distance && field === 'duration' && !s.distance && distance) update('distance', distance)
    if (inputs.distance && field === 'distance' && !s.duration && duration) update('duration', duration)
    if (field === 'reps') update(field, Math.round(clampStep(s.actual_reps || s.target_reps, by, { min: 0 })))
    else if (field === 'weight') update(field, clampStep(displayWeight(s.actual_weight || s.target_weight, unit), by, { min: 0 }))
    else if (field === 'duration') update(field, Math.min(MAX_DURATION_SECONDS, Math.max(0, duration + by)))
    else update(field, displayToMeters(clampStep(Math.round(metersToDisplay(distance, unit) * 100) / 100, by, { min: 0 }), unit))
  }

  const undo = () => {
    const at = session().undoLast()
    haptic.tap()
    if (!at) return
    goTo(at.exIdx, at.setIdx)
    announce(t(at.restored ? 'gym.plate.restored' : 'gym.plate.undone', { set: setOrdinalLabel(t, setOrdinals(rowsNow()[at.exIdx].sets)[at.setIdx]), name: rowsNow()[at.exIdx].exercise.name }))
  }

  const nextIdx = nextOpenExercise(rows, exIdx)
  // After a lift's last set How to shows the one that comes next.
  const upNext = howTo && pick == null && action === 'next'
  const readIdx = !howTo ? exIdx : Math.min(pick ?? (upNext ? nextIdx : exIdx), rows.length - 1)
  const read = rows[readIdx]
  const readTag = memberTag(rows, readIdx)
  const nth = set ? ords[shown.setIdx].ordinal : 0
  const label = ((): string => {
    switch (action) {
      case 'back': {
        const open = row.sets.findIndex((s) => !s.completed)
        return open < 0 ? t('gym.plate.ok') : t('gym.plate.backTo', { set: setOrdinalInline(t, ords[open]) })
      }
      case 'next': return t('gym.plate.next', { name: rows[nextIdx].exercise.name })
      case 'finish': return t('gym.plate.finish')
      case 'weight': return t('gym.plate.enterWeight')
      case 'reps': return t('gym.plate.enterReps')
      case 'hold': return t('gym.plate.startHold')
      default:
        if (askedHere && set && inputs.weight && !(set.actual_weight > 0) && !(set.target_weight > 0)) return t('gym.plate.noWeight')
        if (set?.is_warmup) return t('gym.plate.warmupDone')
        if (tag) return t('gym.plate.tagDone', { tag: `${tag}${nth}` })
        if (inputs.distance && row.sets.length === 1) return t('gym.plate.runDone')
        return t('gym.plate.setDone', { n: nth })
    }
  })()
  // With the plate out of sight the button names what it logs.
  const logs = ((): string => {
    if (!howTo || action !== 'log' || !set) return label
    const v = savedValues(row, set, unit)
    const short = v.weight && v.reps ? `${plateNumberText(displayWeight(v.weight, unit))} × ${v.reps}` : savedWords(row, set, unit, t)
    return short ? t('workouts.howTo.logs', { label, values: short }) : label
  })()
  // Never done: said only when what the phone holds about last times can tell.
  const neverDone = lastKnown && !lastTimes[row.exercise_id]
  const firstTime = neverDone && !!set && !shown.editing && !set.is_warmup
    && shown.setIdx === row.sets.findIndex((s) => !s.is_warmup)
    && !rows.some((r) => r.exercise_id === row.exercise_id && r.sets.some((s) => s.completed))
  const say = action === 'log' && set ? [label, savedWords(row, set, unit, t)].filter(Boolean).join(', ') : undefined

  // The rest that the next tick will start, for the strip while none runs. In a superset the round's
  // last member says how long, and mid-round none starts.
  const round = set && !set.completed ? roundRest(rows.map((r, i) => (i !== exIdx ? r : { ...r, sets: r.sets.map((s, j) => (j === shown.setIdx ? { ...s, completed: true } : s)) })), exIdx, shown.setIdx) : null
  const restRow = rows[round?.sourceExIdx ?? exIdx]
  const restOn = settings.rest_enabled !== false && set?.timer_started_at == null && (!round || round.rest)
  const nextRest = restOn ? restRow.rest_seconds ?? settings.rest_seconds_default ?? 90 : 0

  const last = set ? lastTimeWords(lastSetFor(lastTimes, row.exercise_id, row.sets, shown.setIdx, setsBefore(rows, exIdx)), { unit, t }) : null
  const planned = set ? shownTarget(set) : undefined

  // The line under the plate: left is last time's numbers, right who is next or pace.
  let right: ReactNode = null
  if (group && set) {
    const sim = rows.map((r, i) => (i !== exIdx ? r : { ...r, sets: r.sets.map((s, j) => (j === shown.setIdx ? { ...s, completed: true } : s)) }))
    const to = nextSupersetTarget(sim, exIdx, shown.setIdx)
    if (to && !set.completed) {
      const rests = !!round?.rest && nextRest > 0
      const name = rows[to.exIdx].exercise.name
      const args = { name, set: setOrdinalInline(t, setOrdinals(rows[to.exIdx].sets)[to.setIdx]) }
      right = (
        <Text testID="gym-superset-then" numberOfLines={2} accessibilityLabel={rests ? t('gym.superset.thenRest', { ...args, rest: formatDuration(nextRest) }) : t('gym.superset.thenStraight', args)} className="shrink text-right font-sans-semibold text-base" style={{ color: ink.quiet }}>
          {rests ? t('gym.plate.thenRest') : t('gym.plate.then', { name })}
        </Text>
      )
    }
  } else if (set && inputs.distance) {
    const effort = sessionSetEffort(set, type)
    const pace = paceLabel(effort.distance ?? 0, effort.duration ?? 0, unit)
    if (pace) right = <Text className="text-right font-sans-semibold text-base" style={{ color: ink.quiet, fontVariant: ['tabular-nums'] }}>{pace}</Text>
  }

  const hollow = (): ReactNode => {
    if (action === 'next') {
      const nextRow = rows[nextIdx]
      const first = nextRow.sets.find((s) => !s.completed)
      const inNext = setInputs(trackingTypeOf(nextRow.exercise))
      const parts = first ? [
        inNext.weight && (first.actual_weight || first.target_weight) > 0 ? plateNumberText(displayWeight(first.actual_weight || first.target_weight, unit)) : '',
        inNext.reps && (first.actual_reps || first.target_reps) > 0 ? String(first.actual_reps || first.target_reps) : '',
      ].filter(Boolean) : []
      return <HollowPlate title={nextRow.exercise.name} value={parts.join(' × ')} />
    }
    return <HollowPlate title={t('gym.plate.allDone')} />
  }
  const best = !set ? bestSet(row.sets.filter((s) => s.completed).map((s) => ({ ...savedValues(row, s, unit), is_warmup: s.is_warmup })), type) : null

  const acts: Act[] = shown.editing && set ? [
    { id: 'notDone', label: t('gym.plate.notDone'), icon: Undo2, onPress: () => { applyRestOnToggle(exIdx, shown.setIdx); haptic.tap(); goTo(exIdx, shown.setIdx) } },
    { id: 'warmup', label: t('gym.plate.warmup'), icon: Flame, selected: !!set.is_warmup, onPress: () => { haptic.select(); session().setWarmup(exIdx, shown.setIdx, !set.is_warmup) } },
    { id: 'effort', label: t('gym.plate.effort'), icon: Gauge, selected: !!set.rpe, onPress: () => onSetOptions(shown.setIdx) },
    { id: 'remove', label: t('gym.plate.remove'), icon: Trash2, disabled: row.sets.length < 2, onPress: () => { setEdit(null); session().removeSet(exIdx, shown.setIdx) } },
  ] : [
    { id: 'undo', label: t('gym.plate.undo'), icon: Undo2, disabled: !logged, onPress: undo },
    { id: 'addSet', label: t('gym.plate.addSet'), say: t('workouts.active.addSet'), icon: Plus, onPress: () => { haptic.tap(); session().addSet(exIdx) } },
    { id: 'swap', label: t('gym.plate.swap'), say: t('workouts.swap.action'), icon: Repeat, disabled: row.sets.every((s) => s.completed), onPress: onSwap },
    howTo
      ? { id: 'howTo', label: t('common.close'), icon: ChevronDown, expanded: true, onPress: closeHowTo }
      : { id: 'howTo', label: t('gym.plate.howTo'), icon: Info, expanded: false, onPress: () => { openHowTo(); announce(t('workouts.howTo.label', { name: row.exercise.name })) } },
  ]

  const chevron = (direction: 1 | -1) => (
    <Pressable
      onPress={() => {
        haptic.select()
        if (howTo) setPick((readIdx + direction + rows.length) % rows.length)
        else goTo((exIdx + direction + rows.length) % rows.length)
      }}
      accessibilityRole={WEB_BUTTON}
      accessibilityLabel={t(direction < 0 ? 'gym.plate.previousExercise' : 'gym.plate.nextExercise')}
      className={`h-11 w-11 items-center justify-center rounded-xl active:opacity-60 ${interactive('hover:opacity-70')}`}
    >
      {direction < 0 ? <ChevronLeft size={20} color={colors.txSecondary} /> : <ChevronRight size={20} color={colors.txSecondary} />}
    </Pressable>
  )
  const actionRow = <ActionRow acts={acts} wrap={large} />

  return (
    <KeyboardAvoid fullBleed>
      {header}
      <View className="px-5">
        <View className="min-h-11 flex-row items-center" style={{ marginRight: -10 }}>
          <Pressable
            ref={switcherRef}
            testID="gym-exercise-switcher"
            onPress={onSwitcher}
            accessibilityRole="button"
            accessibilityLabel={[t('gym.exercises.switcher', { current: readIdx + 1, total: rows.length, name: read.exercise.name }), ...(group && readIdx === exIdx ? [t('workouts.superset.position', { letter: group.letter, position: exIdx - group.start + 1, total: group.end - group.start + 1 })] : []), ...(upNext ? [t('workouts.howTo.next')] : []), muscleLabel(read.exercise.muscle_group), ...(readIdx === exIdx ? [setsDone] : [])].join(', ')}
            className="min-h-11 min-w-0 flex-1 flex-row items-center gap-2 active:opacity-60"
          >
            <Text numberOfLines={2} maxFontSizeMultiplier={1.4} className="shrink font-display text-tx-primary" style={{ fontSize: read.exercise.name.length > 26 ? 21 : read.exercise.name.length > 18 || small ? 23 : 29 }}>{read.exercise.name}</Text>
            {readTag || upNext ? (
              <View className="min-w-6 items-center rounded-full bg-tx-primary px-2 py-0.5"><Text className="font-sans-bold text-sm text-tx-inverse">{upNext ? t('workouts.howTo.next') : readTag}</Text></View>
            ) : null}
          </Pressable>
          {rows.length > 1 ? <>{chevron(-1)}{chevron(1)}</> : null}
        </View>
        {row.notes && !howTo ? (
          <Pressable onPress={onNote} accessibilityRole="button" accessibilityLabel={`${t('gym.plate.note')}: ${row.notes}`} className="min-h-11 justify-center">
            <AppText variant="caption" color="secondary" numberOfLines={1}>{row.notes}</AppText>
          </Pressable>
        ) : null}
      </View>
      <View className="flex-1 overflow-hidden">
      {/* Everything above the rest strip gives way: at large text or with the keyboard up it scrolls.
          Under How to it keeps its place, unseen and out of reach. */}
      <View
        testID="gym-plate-area"
        className="flex-1"
        style={howTo ? (Platform.OS === 'web' ? { visibility: 'hidden' } as object : { opacity: 0 }) : undefined}
        pointerEvents={howTo ? 'none' : 'auto'}
        aria-hidden={howTo}
        accessibilityElementsHidden={howTo}
        importantForAccessibility={howTo ? 'no-hide-descendants' : 'auto'}
      >
      <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 20 }} keyboardShouldPersistTaps="handled">
        {typing ? null : (
          <SetBar rows={rows} exIdx={exIdx} current={here} editing={shown.editing} restingKey={restKey} landing={landing} small={small} onSelect={select} />
        )}
        {set ? (
          <SetPlate
            type={type}
            colour={plateColour(rows, exIdx, set.is_warmup)}
            unit={unit}
            value={{ weight: displayWeight(set.actual_weight, unit), reps: set.actual_reps, duration: set.duration, distance: set.distance }}
            targets={{
              reps: set.target_reps > 0 ? String(set.target_reps) : undefined,
              weight: set.target_weight > 0 ? String(displayWeight(set.target_weight, unit)) : undefined,
              duration: planned?.target_duration ? formatDuration(planned.target_duration) : undefined,
              distance: planned?.target_distance ? String(Math.round(metersToDisplay(planned.target_distance, unit) * 100) / 100) : undefined,
            }}
            targetSeconds={set.target_duration}
            runningSince={set.timer_started_at}
            onType={update}
            onStep={step}
            resetKey={stepKey({ exIdx, setIdx: shown.setIdx })}
            weightRef={(r) => { weightInput.current = r }}
            landing={landing}
            repsRef={(r) => { repsInput.current = r }}
            onHold={session().holdSaves}
            // A hold stopped by mistake goes on from here; the main button only logs what it has.
            watch={!set.completed && (inputs.distance || (inputs.duration && !!set.duration && set.timer_started_at == null)) ? {
              running: set.timer_started_at != null,
              onStart: () => startWatch(exIdx, shown.setIdx),
              onStop: () => stopWatch(exIdx, shown.setIdx),
            } : undefined}
            rim={<Rim holdSince={set.timer_started_at} holdBase={set.duration} holdTarget={set.target_duration} />}
          />
        ) : hollow()}
        {typing ? null : firstTime ? (
          <View>
            <FirstTime exercise={row.exercise} weighted={inputs.weight && needsWeight(row.exercise)} small={small} onPress={openHowTo} />
            {right ? <View className="min-h-11 justify-center">{right}</View> : null}
          </View>
        ) : weightTip(row) && set && !neverDone ? <WeightTip /> : (
          <View testID="gym-info-line" className={`min-h-11 flex-row items-center justify-between gap-3 ${large ? 'flex-wrap' : ''}`}>
            <View testID="gym-last-time" className="min-w-0 flex-1">
              {best ? <Text numberOfLines={2} className="text-center font-sans-semibold text-base" style={{ color: accent }}>{`${row.exercise.name}: ${formatSet(best, { unit, t })}`}</Text> : null}
              {last ? <Text testID="last-time" numberOfLines={2} accessibilityLabel={last.label} className="font-sans-semibold text-base" style={{ color: ink.quiet, fontVariant: ['tabular-nums'] }}>{last.text}</Text> : null}
            </View>
            {right}
          </View>
        )}
        {large && !typing ? actionRow : null}
      </ScrollView>
      </View>
      {howTo ? (
        <Animated.View
          testID="gym-how-to"
          accessibilityLabel={t('workouts.howTo.label', { name: read.exercise.name })}
          role="group"
          entering={reduced ? FadeIn.duration(DURATION.fast) : SlideInDown.duration(DURATION.slow).easing(EASING.enter)}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        >
          <HowTo key={read.exercise_id} exercise={read.exercise} onClose={closeHowTo} closeOnPicture={large} editable />
        </Animated.View>
      ) : null}
      </View>
      <View className="px-5" style={{ paddingBottom: typing ? 8 : insets.bottom + 4 }}>
        {typing ? null : (
          <View className="mb-2">
            <RestStrip next={nextRest} small={small} off={restOn && restRow.rest_seconds === 0} onLength={onRestLength} />
          </View>
        )}
        <MainButton
          label={logs}
          say={say}
          small={small}
          onPress={press}
          hold={action === 'stop' ? { since: set!.timer_started_at!, base: set!.duration } : undefined}
        />
        {large || typing ? null : actionRow}
      </View>
    </KeyboardAvoid>
  )
}
