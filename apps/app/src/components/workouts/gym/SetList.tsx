import { Fragment, forwardRef, memo, useCallback, useEffect, useImperativeHandle, useRef, useState, type ComponentRef, type RefObject } from 'react'
import { Image, Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions, type ScrollViewInstance } from 'react-native'
import { router, type Href } from 'expo-router'
import { useShallow } from 'zustand/react/shallow'
import {
  displayToLbs, displayWeight, exerciseDone, formatDuration, formatRpe, groupColorIndex, groupOf, lastSetFor, lastTimeWords, metersToDisplay, needsWeight,
  currentRound, totalRounds, paceLabel, restLabel, sessionTitle, setOrdinals, setsBefore, shownTarget, trackingTypeOf, useTranslation,
} from '@lyftr/shared'
import { AppText, KEYBOARD_DONE_ID, Menu, type MenuItem } from '../../ui'
import { Info, Plus, X } from '../../ui/icons'
import { WEB_BUTTON, interactive } from '../../ui/interaction'
import { linkProps } from '../../ui/link'
import { PLATE } from '../../ui/objects/hues'
import { useTheme } from '../../../theme/useTheme'
import { useSettingsStore, useWorkoutSession } from '../../../lib/lyftr'
import { useLastTimes } from '../../../lib/useLastTime'
import { useSessionLifter, useWeightTip } from '../../../lib/useSessionLifter'
import { SetFields, WarmupMark, type SetField, type SetFieldsHandle } from '../SetFields'
import { setOrdinalInline, setOrdinalLabel } from '../SetOptionsSheet'
import { AddSupersetPill, SupersetBlock, SupersetConnector, SupersetRestFooter } from '../superset'
import { HowToCard, WeightTip } from '../HowToCard'
import { ExerciseQueueRow } from '../ExerciseQueueRow'
import { useRevealNext } from '../useRevealNext'
import { DISC } from './art'
import { memberTag, plateColour, shownSet } from './model'
import { useIsNewBest } from './moments'
import { useRunningSeconds } from './useRunningSeconds'

/** What the list can ask of the workout. The same object for as long as the screen lives, so no row redraws for it. */
export interface SetListActions {
  onTick: (exIdx: number, setIdx: number) => void
  onHowTo: (exIdx: number) => void
  /** Another exercise, opened from its line in someone's first workout. */
  onOpen: (exIdx: number) => void
  /** Not done, warm-up, effort and remove. */
  onOptions: (exIdx: number, setIdx: number) => void
  /** A number was tapped: the main button is now about this set. */
  onFocusSet: (exIdx: number, setIdx: number) => void
  menu: (exIdx: number) => MenuItem[]
  onAddSet: (exIdx: number) => void
  onRemoveExercise: (exIdx: number) => void
  onPair: (exIdx: number) => void
  onAddExercise: () => void
  onReorder: () => void
  onDiscard: () => void
}

export interface SetListHandle { focus: (exIdx: number, setIdx: number, field: SetField) => void }

type Register = (key: string, handle: SetFieldsHandle | null) => void
type ViewRef = ComponentRef<typeof View>

const PLATE_LOOK = 'plate' as const
const NAME_ROLE = 'button' as const
const exerciseHref = (id: number) => `/workouts/exercise/${id}`
const at = (exIdx: number) => useWorkoutSession.getState().session?.exercises[exIdx]

function RunningClock({ since, base, label }: { since: number; base: number; label: string }) {
  const seconds = useRunningSeconds(since, base)
  return (
    <Text accessibilityRole="timer" accessibilityLabel={`${label} ${formatDuration(seconds)}`} className="min-h-11 flex-1 py-2 text-right font-display text-xl text-tx-primary" style={{ fontVariant: ['tabular-nums'] }}>
      {formatDuration(seconds)}
    </Text>
  )
}

const SetRow = memo(function SetRow({ exIdx, setIdx, unit, actions, register, onNext, currentRef }: {
  exIdx: number
  setIdx: number
  unit: string
  actions: SetListActions
  register: Register
  onNext: (exIdx: number, setIdx: number) => void
  currentRef: RefObject<ViewRef | null>
}) {
  const { t } = useTranslation()
  const { isDark, accent } = useTheme()
  const ink = PLATE[isDark ? 'dark' : 'light']
  const large = useWindowDimensions().fontScale >= 1.3
  const weightUnit = useSettingsStore((s) => s.settings.weight_unit)
  const set = useWorkoutSession((s) => s.session?.exercises[exIdx]?.sets[setIdx])
  const ord = useWorkoutSession(useShallow((s) => setOrdinals(s.session?.exercises[exIdx]?.sets ?? [])[setIdx]))
  const before = useWorkoutSession((s) => setsBefore(s.session?.exercises ?? [], exIdx))
  const current = useWorkoutSession((s) => s.gymExIdx === exIdx && shownSet(s.session?.exercises[exIdx]?.sets ?? [], s.gymSetIdx, null).setIdx === setIdx)
  const colour = useWorkoutSession((s) => (s.session?.exercises[exIdx] ? plateColour(s.session.exercises, exIdx, s.session.exercises[exIdx].sets[setIdx]?.is_warmup) : 'bright'))
  const best = useIsNewBest(`${exIdx}:${setIdx}`)
  const lastTimes = useLastTimes()
  const ref = useCallback((r: SetFieldsHandle | null) => register(`${exIdx}:${setIdx}`, r), [register, exIdx, setIdx])
  const row = at(exIdx)
  if (!set || !row || !ord) return null

  const type = trackingTypeOf(row.exercise)
  const name = row.exercise.name
  const labelArgs = { set: setOrdinalInline(t, ord), name }
  const last = lastTimeWords(lastSetFor(lastTimes, row.exercise_id, row.sets, setIdx, before), { unit, t })
  const planned = shownTarget(set)
  const asksWeight = current && !(set.target_weight > 0) && needsWeight(row.exercise)
  const caption = [
    type === 'distance_time' ? paceLabel(set.distance ?? 0, set.duration ?? 0, unit) : '',
    set.rpe ? t('workouts.set.rpeValue', { value: formatRpe(set.rpe) }) : '',
  ].filter(Boolean).join(' · ')
  const running = set.timer_started_at != null

  const about = (
    <View className={large ? 'w-full flex-row flex-wrap gap-x-3 pl-9' : 'min-w-0 flex-1 pr-1'}>
      {best ? <Text testID="gym-list-best" numberOfLines={2} className="font-sans-bold text-[12px] leading-4" style={{ color: accent }}>{t('gym.best.title')}</Text> : null}
      {last && !best ? <Text testID="last-time" numberOfLines={2} accessibilityLabel={last.label} className="font-sans text-[12px] leading-4" style={{ color: ink.quiet, fontVariant: ['tabular-nums'] }}>{last.text}</Text> : null}
      {caption ? <Text numberOfLines={1} className="font-sans text-[12px] leading-4" style={{ color: ink.quiet, fontVariant: ['tabular-nums'] }}>{caption}</Text> : null}
    </View>
  )

  return (
    <View
      ref={current ? currentRef : undefined}
      collapsable={false}
      testID={`gym-row-${exIdx}-${setIdx}`}
      className={`flex-row flex-wrap items-center rounded-2xl border-2 ${current ? '' : 'border-transparent'}`}
      style={current ? { borderColor: ink.on } : undefined}
    >
      <Pressable
        onPress={() => actions.onOptions(exIdx, setIdx)}
        accessibilityRole={WEB_BUTTON}
        accessibilityLabel={t('gym.list.options', { set: setOrdinalLabel(t, ord), name })}
        className="h-11 w-11 items-center justify-center rounded-xl active:opacity-60"
      >
        {set.is_warmup ? <WarmupMark label={setOrdinalLabel(t, ord)} /> : (
          <Text maxFontSizeMultiplier={1.4} className="font-sans-bold text-base" style={{ color: current ? ink.text : ink.quiet, fontVariant: ['tabular-nums'] }}>{ord.ordinal}</Text>
        )}
      </Pressable>
      {large ? <View className="flex-1" /> : about}
      <View className="flex-row items-center gap-1" style={large ? { flex: 6 } : { width: type === 'weight_reps' || type === 'time_weight' || type === 'distance_time' ? 184 : 110 }}>
        {running ? <RunningClock since={set.timer_started_at!} base={set.duration ?? 0} label={t('gym.labels.time')} /> : (
          <SetFields
            ref={ref}
            look={PLATE_LOOK}
            type={type}
            unit={unit}
            value={{ weight: displayWeight(set.actual_weight, unit), reps: set.actual_reps, duration: set.duration, distance: set.distance }}
            onChange={(field, v) => {
              const store = useWorkoutSession.getState()
              if (field === 'reps') store.updateSet(exIdx, setIdx, 'actual_reps', v)
              else if (field === 'weight') store.updateSet(exIdx, setIdx, 'actual_weight', displayToLbs(v, weightUnit))
              else store.updateSet(exIdx, setIdx, field, v)
            }}
            placeholders={{
              reps: set.target_reps > 0 ? String(set.target_reps) : '–',
              weight: set.target_weight > 0 ? String(displayWeight(set.target_weight, unit)) : asksWeight ? t('workouts.active.addWeight') : '–',
              duration: planned.target_duration ? formatDuration(planned.target_duration) : undefined,
              distance: planned.target_distance ? String(Math.round(metersToDisplay(planned.target_distance, unit) * 100) / 100) : '–',
            }}
            invites={{ weight: asksWeight }}
            labels={{
              reps: t('workouts.active.repsLabel', labelArgs),
              weight: t('workouts.active.weightLabel', labelArgs),
              duration: t('workouts.active.timeLabel', labelArgs),
              distance: t('workouts.active.distanceLabel', labelArgs),
            }}
            inputAccessoryViewID={KEYBOARD_DONE_ID}
            onFocus={() => actions.onFocusSet(exIdx, setIdx)}
            onNext={setIdx < row.sets.length - 1 ? () => onNext(exIdx, setIdx) : undefined}
          />
        )}
      </View>
      <Pressable
        testID={`gym-tick-${exIdx}-${setIdx}`}
        onPress={() => actions.onTick(exIdx, setIdx)}
        accessibilityRole="button"
        accessibilityLabel={t(set.completed ? 'workouts.active.completedSet' : 'workouts.active.completeSet', labelArgs) + (best ? `, ${t('gym.best.title')}` : '')}
        accessibilityState={{ selected: !!set.completed }}
        {...(Platform.OS === 'web' ? { 'aria-pressed': !!set.completed } : {})}
        className={`h-11 w-11 items-center justify-center rounded-full active:opacity-60 ${interactive('hover:opacity-80')}`}
      >
        {set.completed
          ? <Image testID={`gym-disc-${best ? 'cream' : colour}`} source={DISC[best ? 'cream' : colour]} style={{ width: 34, height: 34 }} />
          : <View className="h-[30px] w-[30px] rounded-full border-2" style={{ borderColor: current ? ink.on : ink.quiet, borderStyle: current ? 'solid' : 'dashed' }} />}
      </Pressable>
      {large ? about : null}
    </View>
  )
})

function Notes({ exIdx }: { exIdx: number }) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  // Saved as it is typed (react-native-web never fires onEndEditing). The field keeps its own text,
  // so the session's copy never writes back into it.
  const [first] = useState(() => at(exIdx)?.notes ?? '')
  return (
    <TextInput
      defaultValue={first}
      onChangeText={(text) => useWorkoutSession.getState().updateExerciseNotes(exIdx, text)}
      placeholder={t('workouts.active.notes.placeholderMobile')}
      placeholderTextColor={colors.txMuted}
      accessibilityLabel={t('workouts.active.notes.label', { name: at(exIdx)?.exercise.name ?? '' })}
      inputAccessoryViewID={KEYBOARD_DONE_ID}
      className="min-h-11 px-2 font-sans text-sm text-tx-secondary"
    />
  )
}

// One exercise: its name and menu, then its rows. It reads only what changes its own shape, so a
// tick redraws the ticked row and not this.
const Block = memo(function Block({ exIdx, unit, actions, register, onNext, currentRef, guided, howToOpen, pills, tipFor }: {
  exIdx: number
  unit: string
  actions: SetListActions
  register: Register
  onNext: (exIdx: number, setIdx: number) => void
  currentRef: RefObject<ViewRef | null>
  guided: boolean
  howToOpen: boolean
  pills: boolean
  tipFor: ReturnType<typeof useWeightTip>
}) {
  const { t } = useTranslation()
  const { isDark, colors, accent } = useTheme()
  const ink = PLATE[isDark ? 'dark' : 'light']
  const count = useWorkoutSession((s) => s.session?.exercises[exIdx]?.sets.length ?? 0)
  const tip = useWorkoutSession((s) => { const r = s.session?.exercises[exIdx]; return r ? tipFor(r) : false })
  const row = at(exIdx)
  if (!row) return null
  const rows = useWorkoutSession.getState().session!.exercises
  const group = groupOf(rows, exIdx)
  const tag = memberTag(rows, exIdx)
  const href = exerciseHref(row.exercise_id)
  const open = () => router.push(href as unknown as Href)
  const next = rows[exIdx + 1]

  return (
    <View testID={`gym-list-exercise-${exIdx}`} className="pb-1">
      <View className="min-h-11 flex-row items-center gap-2">
        {tag ? <View className="min-w-6 items-center rounded-full bg-tx-primary px-2 py-0.5"><Text className="font-sans-bold text-sm text-tx-inverse">{tag}</Text></View> : null}
        <Pressable
          {...(Platform.OS === 'web' ? linkProps(href, open) : { onPress: open, accessibilityRole: NAME_ROLE })}
          className="min-h-11 min-w-0 flex-1 justify-center active:opacity-60"
        >
          <Text numberOfLines={2} maxFontSizeMultiplier={1.6} className="font-display text-lg text-tx-primary">{row.exercise.name}</Text>
        </Pressable>
        <Pressable
          onPress={() => actions.onHowTo(exIdx)}
          accessibilityRole={WEB_BUTTON}
          accessibilityLabel={t('workouts.howTo.open', { name: row.exercise.name })}
          className="h-11 w-11 items-center justify-center rounded-xl active:opacity-60"
        >
          <Info size={18} color={colors.txMuted} />
        </Pressable>
        <Menu label={t('gym.list.more', { name: row.exercise.name })} title={row.exercise.name} items={actions.menu(exIdx)} />
      </View>
      {/* A new lifter's first workouts lead with how it is done and what to put on. */}
      {guided ? <HowToCard exercise={row.exercise} initiallyOpen={howToOpen} started={row.sets.some((s) => s.completed)} /> : null}
      {tip ? <WeightTip /> : null}
      {guided ? null : <Notes key={row.exercise_id} exIdx={exIdx} />}
      {Array.from({ length: count }, (_, setIdx) => (
        <SetRow key={setIdx} exIdx={exIdx} setIdx={setIdx} unit={unit} actions={actions} register={register} onNext={onNext} currentRef={currentRef} />
      ))}
      {guided ? <Notes key={row.exercise_id} exIdx={exIdx} /> : null}
      <View className="min-h-11 flex-row items-center justify-between">
        <Pressable
          onPress={() => actions.onAddSet(exIdx)}
          accessibilityRole={WEB_BUTTON}
          accessibilityLabel={t('gym.list.addSet', { name: row.exercise.name })}
          className="min-h-11 min-w-11 flex-row items-center gap-1 px-2 active:opacity-60"
        >
          <Plus size={16} color={accent} />
          <Text maxFontSizeMultiplier={1.6} className="font-sans-semibold text-sm" style={{ color: accent }}>{t('workouts.active.addSet')}</Text>
        </Pressable>
        {/* In someone's first workouts one stray tap must not drop an exercise: it is in the menu. */}
        {guided ? null : (
          <Pressable
            onPress={() => actions.onRemoveExercise(exIdx)}
            accessibilityRole={WEB_BUTTON}
            accessibilityLabel={t('gym.list.remove', { name: row.exercise.name })}
            className="h-11 w-11 items-center justify-center rounded-xl active:opacity-60"
          >
            <X size={16} color={colors.txMuted} />
          </Pressable>
        )}
      </View>
      {next && pills && (!group || exIdx === group.end) ? (
        <AddSupersetPill aName={row.exercise.name} bName={next.exercise.name} onPress={() => actions.onPair(exIdx)} />
      ) : null}
      {!group ? <View className="mt-1 h-px" style={{ backgroundColor: ink.line }} /> : null}
    </View>
  )
})

/** Every exercise with a plate for each set as its tick. */
export const SetList = memo(forwardRef<SetListHandle, { unit: string; actions: SetListActions }>(function SetList({ unit, actions }, handle) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  // Which exercises there are and how they are joined; a tick changes none of it.
  const shape = useWorkoutSession((s) => (s.session?.exercises ?? []).map((e) => `${e.exercise_id}:${e.superset_group ?? ''}:${e.sets.length}`).join('|'))
  const cursor = useWorkoutSession((s) => `${s.gymExIdx}:${shownSet(s.session?.exercises[s.gymExIdx]?.sets ?? [], s.gymSetIdx, null).setIdx}`)
  const stage = useSessionLifter()
  const tipFor = useWeightTip(stage)
  const scroll = useRef<ScrollViewInstance>(null)
  const { nextRef, topRef, reveal } = useRevealNext(scroll)
  useEffect(() => { reveal() }, [cursor, reveal])

  const fields = useRef(new Map<string, SetFieldsHandle>())
  const register = useCallback<Register>((key, h) => { if (h) fields.current.set(key, h); else fields.current.delete(key) }, [])
  const onNext = useCallback((exIdx: number, setIdx: number) => fields.current.get(`${exIdx}:${setIdx + 1}`)?.focus(), [])
  useImperativeHandle(handle, () => ({ focus: (exIdx, setIdx, field) => fields.current.get(`${exIdx}:${setIdx}`)?.focus(field) }), [])

  // In someone's first workouts one exercise is open and the others are a line each.
  const openIdx = useWorkoutSession((s) => Math.max(0, Math.min(s.gymExIdx, (s.session?.exercises.length ?? 1) - 1)))
  const nextUp = useWorkoutSession((s) => (s.session?.exercises ?? []).findIndex((e, i) => i > s.gymExIdx && !exerciseDone(e.sets)))
  const name = useWorkoutSession((s) => (s.session ? sessionTitle(s.session) : ''))
  // A superset's header counts rounds: read as one string, so it moves only when a round does.
  useWorkoutSession((s) => {
    const rows = s.session?.exercises ?? []
    return rows.map((_, i) => { const g = groupOf(rows, i); return g && g.start === i ? currentRound(rows, g.start, g.end) : '' }).join(',')
  })
  const rest = useSettingsStore((s) => (s.settings.rest_enabled === false ? 0 : s.settings.rest_seconds_default ?? 90))
  const ids = shape ? shape.split('|') : []
  const seen = new Map<string, number>()
  const keys = ids.map((part) => {
    const id = part.split(':')[0]
    seen.set(id, (seen.get(id) ?? 0) + 1)
    return `${id}-${seen.get(id)}`
  })

  const segments: { start: number; end: number }[] = []
  for (let i = 0; i < ids.length;) {
    const end = groupOf(useWorkoutSession.getState().session!.exercises, i)?.end ?? i
    segments.push({ start: i, end })
    i = end + 1
  }

  return (
    <ScrollView ref={scroll} testID="gym-set-list" className="flex-1" contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 8 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View ref={topRef} collapsable={false} pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 1 }} />
      <View className="px-2 pb-1">
        {name ? <Text accessibilityRole="header" numberOfLines={2} maxFontSizeMultiplier={1.6} className="font-display text-xl text-tx-primary">{name}</Text> : null}
        {stage.guided && ids.length > 0 ? <Text className="font-sans text-sm text-tx-muted">{t('workouts.active.exerciseOf', { current: openIdx + 1, total: ids.length })}</Text> : null}
      </View>
      {segments.map(({ start, end }) => {
        const rows = useWorkoutSession.getState().session!.exercises
        const group = groupOf(rows, start)
        const members = Array.from({ length: end - start + 1 }, (_, k) => start + k)
        const item = (i: number) => (stage.guided && (openIdx < start || openIdx > end) ? (
          <View key={keys[i]} className="pb-2">
            <ExerciseQueueRow ex={at(i)!} index={i} next={i === nextUp} onOpen={actions.onOpen} />
          </View>
        ) : (
          <Block
            key={keys[i]}
            exIdx={i}
            unit={unit}
            actions={actions}
            register={register}
            onNext={onNext}
            currentRef={nextRef}
            guided={stage.guided}
            howToOpen={stage.howToOpen}
            // Pairing is not for someone's first workouts; it stays in the exercise's menu.
            pills={!stage.firstWorkouts}
            tipFor={tipFor}
          />
        ))
        if (!group) return item(start)
        const total = totalRounds(rows, start, end)
        const round = currentRound(rows, start, end)
        const last = rows[end]
        const seconds = rest ? last.rest_seconds ?? rest : 0
        const colour = groupColorIndex(rows, start)
        return (
          <View key={keys[start]} className="pb-2">
            <SupersetBlock
              letter={group.letter}
              colorIndex={colour}
              count={members.length}
              round={round}
              total={total}
              live
              footer={seconds > 0 ? <SupersetRestFooter rest={restLabel(seconds)} afterName={last.exercise.name} nextRound={round < total ? round + 1 : null} colorIndex={colour} /> : null}
            >
              {members.map((i, k) => (
                <Fragment key={keys[i]}>
                  {k > 0 ? <SupersetConnector nextName={rows[i].exercise.name} colorIndex={colour} /> : null}
                  {item(i)}
                </Fragment>
              ))}
            </SupersetBlock>
          </View>
        )
      })}
      <View className="flex-row flex-wrap items-center justify-center gap-x-2 pt-2">
        <Pressable onPress={actions.onAddExercise} accessibilityRole={WEB_BUTTON} className="min-h-11 flex-row items-center gap-1.5 rounded-xl px-3 active:opacity-60">
          <Plus size={16} color={colors.txSecondary} />
          <Text className="font-sans-semibold text-sm text-tx-secondary">{t('workouts.active.addExercise')}</Text>
        </Pressable>
        {ids.length > 1 ? (
          <Pressable onPress={actions.onReorder} accessibilityRole={WEB_BUTTON} className="min-h-11 justify-center rounded-xl px-3 active:opacity-60">
            <Text className="font-sans-semibold text-sm text-tx-secondary">{t('workouts.reorder.title')}</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={actions.onDiscard} accessibilityRole={WEB_BUTTON} className="min-h-11 justify-center rounded-xl px-3 active:opacity-60">
          <Text className="font-sans text-sm text-tx-muted">{t('workouts.active.cancelWorkout')}</Text>
        </Pressable>
      </View>
    </ScrollView>
  )
}))
