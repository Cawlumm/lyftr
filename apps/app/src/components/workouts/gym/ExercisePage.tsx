import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Keyboard, Pressable, ScrollView, Text, View, useWindowDimensions, type PressableInstance, type TextInputInstance } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  bestSet, unitKnown, clampStep, displayToLbs, displayToMeters, displayWeight, formatDuration, groupOf, MAX_DURATION_SECONDS,
  lastSetFor, lastTimeWords, metersToDisplay, nextSupersetTarget, paceLabel, roundRest, setInputs, setOrdinals, setsBefore, setStep, shownTarget, trackingTypeOf, useTranslation,
  weightShort, type ActiveSessionExercise, type ActiveSessionSet,
} from '@lyftr/shared'
import { AppText } from '../../ui'
import { KeyboardAvoid, useKeyboardUp } from '../../ui/KeyboardAvoid'
import { ChevronLeft, ChevronRight, Flame, Gauge, Info, Plus, Repeat, Trash2, Undo2 } from '../../ui/icons'
import { WEB_BUTTON, interactive } from '../../ui/interaction'
import { PLATE } from '../../ui/objects/hues'
import { useTheme } from '../../../theme/useTheme'
import { useSettingsStore, useWorkoutSession } from '../../../lib/lyftr'
import { useDisplayUnit, useUnitAsk } from '../../../lib/useUnitKnown'
import { useLastTimes } from '../../../lib/useLastTime'
import { useSessionLifter, useWeightTip } from '../../../lib/useSessionLifter'
import { applyRestOnToggle } from '../../../lib/restOnSetToggle'
import { haptic } from '../../../lib/haptics'
import { muscleLabel } from '../../../utils/exerciseUtils'
import { setHaptic } from '../setMotion'
import { WeightTip } from '../HowToCard'
import { setOrdinalInline, setOrdinalLabel } from '../SetOptionsSheet'
import type { SetField } from '../SetFields'
import { HollowPlate, SetPlate, plateNumberText } from './SetPlate'
import { SetBar, stepKey, type Landing } from './SetBar'
import { RestStrip, Rim } from './RestStrip'
import { MainButton } from './MainButton'
import { ActionRow, type Act } from './ActionRow'
import { actionFor, memberTag, nextOpenExercise, plateColour, shownSet, type Step } from './model'

// Two sets logged within this are one breath: the plate is simply on the bar.
const QUICK_MS = 700
// Under this a phone gets the smaller bar, strip and button.
const SHORT_HEIGHT = 760

const session = () => useWorkoutSession.getState()
const rowsNow = () => session().session?.exercises ?? []

// A set's numbers in words, only the ones it holds.
function useValues(unit: string) {
  const { t } = useTranslation()
  return (row: ActiveSessionExercise, s: ActiveSessionSet): string[] => {
    const inputs = setInputs(trackingTypeOf(row.exercise))
    const weight = s.actual_weight || s.target_weight
    const reps = s.actual_reps || s.target_reps
    const duration = s.duration || s.target_duration
    const distance = s.distance || s.target_distance
    return [
      inputs.weight && weight > 0 ? `${plateNumberText(displayWeight(weight, unit))} ${unit}`.trim() : '',
      inputs.reps && reps > 0 ? t('common.count.reps', { count: reps }) : '',
      inputs.distance && distance ? `${plateNumberText(metersToDisplay(distance, unit))} ${unit === 'kg' ? 'km' : 'mi'}` : '',
      inputs.duration && duration ? formatDuration(duration) : '',
    ].filter(Boolean)
  }
}

interface Props {
  /** The top line: the whole workout's controls. */
  header: ReactNode
  switcherRef: React.RefObject<PressableInstance | null>
  onSwitcher: () => void
  onFinish: () => void
  onHowTo: () => void
  onSwap: () => void
  onNote: () => void
  onSetOptions: (setIdx: number) => void
  /** Which set is on the plate, for the menu that acts on it. */
  onShown: (setIdx: number) => void
  announce: (message: string) => void
}

export function ExercisePage({ header, switcherRef, onSwitcher, onFinish, onHowTo, onSwap, onNote, onSetOptions, onShown, announce }: Props) {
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
  const values = useValues(unit)
  const lastTimes = useLastTimes()
  const { isDark, colors, accent } = useTheme()
  const ink = PLATE[isDark ? 'dark' : 'light']
  const insets = useSafeAreaInsets()
  const { height, fontScale } = useWindowDimensions()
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
  const weightInput = useRef<TextInputInstance | null>(null)

  const row = rows?.[exIdx]
  const shown = row ? shownSet(row.sets, cursor, edit?.exIdx === exIdx ? edit.setIdx : null) : null
  const shownIdx = shown?.setIdx ?? -1
  useEffect(() => { onShown(shownIdx) }, [shownIdx, onShown])
  if (!rows || !row || !shown) return null

  const set: ActiveSessionSet | undefined = row.sets[shown.setIdx]
  const type = trackingTypeOf(row.exercise)
  const inputs = setInputs(type)
  const action = actionFor(rows, exIdx, shown)
  const group = groupOf(rows, exIdx)
  const tag = memberTag(rows, exIdx)
  const ords = setOrdinals(row.sets)
  const done = row.sets.filter((s) => s.completed && !s.is_warmup).length
  const setsDone = t('workouts.active.setsDone', { done, count: row.sets.filter((s) => !s.is_warmup).length })
  const here: Step | null = set ? { exIdx, setIdx: shown.setIdx } : null

  const goTo = (i: number, setIdx?: number) => {
    setEdit(null)
    const first = rowsNow()[i]?.sets.findIndex((s) => !s.completed) ?? 0
    session().setGymState('exercise', i, setIdx ?? Math.max(0, first))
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
    if (!to) return
    session().setGymState('exercise', to.exIdx, to.setIdx)
    if (to.exIdx !== i) announce(t('gym.superset.next', { name: after[to.exIdx].exercise.name, set: setOrdinalInline(t, setOrdinals(after[to.exIdx].sets)[to.setIdx]) }))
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
    const picked = editRef.current
    const at = shownSet(all[i].sets, now.gymSetIdx, picked?.exIdx === i ? picked.setIdx : null)
    const current = all[i].sets[at.setIdx]
    switch (actionFor(all, i, at)) {
      case 'back': setEdit(null); Keyboard.dismiss(); return
      case 'next': haptic.tap(); goTo(nextOpenExercise(all, i)); return
      case 'finish': onFinish(); return
      case 'weight': {
        // No number is typed in a guessed unit: the button asks, as a press on the plate does.
        if (!unitKnown(useSettingsStore.getState())) { useUnitAsk.getState().ask(true); return }
        const key = `${i}:${at.setIdx}`
        if (asked.current !== key) {
          asked.current = key
          setAsked(key)
          weightInput.current?.focus()
          return
        }
        logSet(i, at.setIdx)
        return
      }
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

  // From the store, not the render: a held grip steps many times between two renders.
  const step = (field: SetField, delta: number) => {
    const s = rowsNow()[exIdx]?.sets[shown.setIdx]
    if (!s) return
    const size = setStep(field, { equipment: row.exercise.equipment, unit, cardio: inputs.distance })
    const by = delta * size
    if (field === 'reps') update(field, Math.round(clampStep(s.actual_reps, by, { min: 0 })))
    else if (field === 'weight') update(field, clampStep(displayWeight(s.actual_weight, unit), by, { min: 0 }))
    else if (field === 'duration') update(field, Math.min(MAX_DURATION_SECONDS, Math.max(0, (s.duration ?? 0) + by)))
    else update(field, displayToMeters(clampStep(Math.round(metersToDisplay(s.distance ?? 0, unit) * 100) / 100, by, { min: 0 }), unit))
  }

  const undo = () => {
    const at = session().undoLast()
    haptic.tap()
    if (!at) return
    goTo(at.exIdx, at.setIdx)
    announce(t('gym.plate.undone', { set: setOrdinalLabel(t, setOrdinals(rowsNow()[at.exIdx].sets)[at.setIdx]), name: rowsNow()[at.exIdx].exercise.name }))
  }

  const nextIdx = nextOpenExercise(rows, exIdx)
  const askedHere = asked.current === `${exIdx}:${shown.setIdx}`
  const nth = set ? ords[shown.setIdx].ordinal : 0
  const label = ((): string => {
    switch (action) {
      case 'back': {
        const open = row.sets.findIndex((s) => !s.completed)
        return open < 0 ? t('gym.plate.ok') : t('gym.plate.backTo', { set: setOrdinalInline(t, ords[open]) })
      }
      case 'next': return t('gym.plate.next', { name: rows[nextIdx].exercise.name })
      case 'finish': return t('gym.plate.finish')
      case 'weight': return t(askedHere ? 'gym.plate.noWeight' : 'gym.plate.enterWeight')
      case 'hold': return t('gym.plate.startHold')
      default:
        if (set?.is_warmup) return t('gym.plate.warmupDone')
        if (tag) return t('gym.plate.tagDone', { tag: `${tag}${nth}` })
        if (inputs.distance && row.sets.length === 1) return t('gym.plate.runDone')
        return t('gym.plate.setDone', { n: nth })
    }
  })()
  const say = action === 'log' && set ? [label, ...values(row, set)].join(', ') : undefined

  // The rest that the next tick will start, for the strip while none runs.
  const round = set && !set.completed ? roundRest(rows.map((r, i) => (i !== exIdx ? r : { ...r, sets: r.sets.map((s, j) => (j === shown.setIdx ? { ...s, completed: true } : s)) })), exIdx, shown.setIdx) : null
  const nextRest = settings.rest_enabled === false || set?.timer_started_at != null ? 0
    : row.rest_seconds ?? settings.rest_seconds_default ?? 90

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
    const pace = paceLabel(set.distance || set.target_distance || 0, set.duration || set.target_duration || 0, unit)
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
  const best = !set ? bestSet(row.sets.filter((s) => s.completed).map((s) => ({ weight: s.actual_weight || s.target_weight, reps: s.actual_reps || s.target_reps, duration: s.duration, distance: s.distance, is_warmup: s.is_warmup })), type) : null

  const acts: Act[] = shown.editing && set ? [
    { id: 'notDone', label: t('gym.plate.notDone'), icon: Undo2, onPress: () => { applyRestOnToggle(exIdx, shown.setIdx); haptic.tap(); goTo(exIdx, shown.setIdx) } },
    { id: 'warmup', label: t('gym.plate.warmup'), icon: Flame, selected: !!set.is_warmup, onPress: () => { haptic.select(); session().setWarmup(exIdx, shown.setIdx, !set.is_warmup) } },
    { id: 'effort', label: t('gym.plate.effort'), icon: Gauge, selected: !!set.rpe, onPress: () => onSetOptions(shown.setIdx) },
    { id: 'remove', label: t('gym.plate.remove'), icon: Trash2, disabled: row.sets.length < 2, onPress: () => { setEdit(null); session().removeSet(exIdx, shown.setIdx) } },
  ] : [
    { id: 'undo', label: t('gym.plate.undo'), icon: Undo2, disabled: !logged, onPress: undo },
    { id: 'addSet', label: t('gym.plate.addSet'), say: t('workouts.active.addSet'), icon: Plus, onPress: () => { haptic.tap(); session().addSet(exIdx) } },
    { id: 'swap', label: t('gym.plate.swap'), say: t('workouts.swap.action'), icon: Repeat, disabled: row.sets.every((s) => s.completed), onPress: onSwap },
    { id: 'howTo', label: t('gym.plate.howTo'), icon: Info, onPress: onHowTo },
  ]

  const chevron = (direction: 1 | -1) => (
    <Pressable
      onPress={() => { haptic.select(); goTo((exIdx + direction + rows.length) % rows.length) }}
      accessibilityRole={WEB_BUTTON}
      accessibilityLabel={t(direction < 0 ? 'gym.plate.previousExercise' : 'gym.plate.nextExercise')}
      className={`h-11 w-11 items-center justify-center rounded-xl active:opacity-60 ${interactive('hover:opacity-70')}`}
    >
      {direction < 0 ? <ChevronLeft size={20} color={colors.txSecondary} /> : <ChevronRight size={20} color={colors.txSecondary} />}
    </Pressable>
  )
  const actionRow = <ActionRow acts={acts} wrap={large} />

  return (
    <KeyboardAvoid>
      {header}
      {/* Everything above the rest strip gives way: at large text or with the keyboard up it scrolls. */}
      <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 20 }} keyboardShouldPersistTaps="handled">
        <View className="min-h-11 flex-row items-center" style={{ marginRight: -10 }}>
          <Pressable
            ref={switcherRef}
            testID="gym-exercise-switcher"
            onPress={onSwitcher}
            accessibilityRole="button"
            accessibilityLabel={[t('gym.exercises.switcher', { current: exIdx + 1, total: rows.length, name: row.exercise.name }), ...(group ? [t('workouts.superset.position', { letter: group.letter, position: exIdx - group.start + 1, total: group.end - group.start + 1 })] : []), muscleLabel(row.exercise.muscle_group), setsDone].join(', ')}
            className="min-h-11 min-w-0 flex-1 flex-row items-center gap-2 active:opacity-60"
          >
            <Text numberOfLines={2} maxFontSizeMultiplier={1.4} className="shrink font-display text-tx-primary" style={{ fontSize: row.exercise.name.length > 26 ? 21 : row.exercise.name.length > 18 || small ? 23 : 29 }}>{row.exercise.name}</Text>
            {tag ? (
              <View className="min-w-6 items-center rounded-full bg-tx-primary px-2 py-0.5"><Text className="font-sans-bold text-sm text-tx-inverse">{tag}</Text></View>
            ) : null}
          </Pressable>
          {rows.length > 1 ? <>{chevron(-1)}{chevron(1)}</> : null}
        </View>
        {row.notes ? (
          <Pressable onPress={onNote} accessibilityRole="button" accessibilityLabel={`${t('gym.plate.note')}: ${row.notes}`} className="min-h-11 justify-center">
            <AppText variant="caption" color="secondary" numberOfLines={1}>{row.notes}</AppText>
          </Pressable>
        ) : null}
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
            watch={inputs.distance && !set.completed ? {
              running: set.timer_started_at != null,
              onStart: () => startWatch(exIdx, shown.setIdx),
              onStop: () => stopWatch(exIdx, shown.setIdx),
            } : undefined}
            rim={<Rim holdSince={set.timer_started_at} holdBase={set.duration} holdTarget={set.target_duration} />}
          />
        ) : hollow()}
        {typing ? null : weightTip(row) && set ? <WeightTip /> : (
          <View testID="gym-info-line" className={`min-h-11 flex-row items-center justify-between gap-3 ${large ? 'flex-wrap' : ''}`}>
            <View testID="gym-last-time" className="min-w-0 flex-1">
              {best ? <Text numberOfLines={2} className="text-center font-sans-semibold text-base" style={{ color: accent }}>{`${row.exercise.name}: ${values(row, { ...row.sets[0], actual_weight: best.weight ?? 0, actual_reps: best.reps ?? 0, duration: best.duration, distance: best.distance }).join(' × ')}`}</Text> : null}
              {last ? <Text testID="last-time" numberOfLines={2} accessibilityLabel={last.label} className="font-sans-semibold text-base" style={{ color: ink.quiet, fontVariant: ['tabular-nums'] }}>{last.text}</Text> : null}
            </View>
            {right}
          </View>
        )}
        {large && !typing ? actionRow : null}
      </ScrollView>
      <View className="px-5" style={{ paddingBottom: typing ? 8 : insets.bottom + 4 }}>
        {typing ? null : <View className="mb-2"><RestStrip next={nextRest} small={small} /></View>}
        <MainButton
          label={label}
          say={say}
          small={small}
          onPress={press}
          hold={action === 'stop' && !inputs.distance ? { since: set!.timer_started_at!, base: set!.duration } : undefined}
        />
        {large || typing ? null : actionRow}
      </View>
    </KeyboardAvoid>
  )
}
