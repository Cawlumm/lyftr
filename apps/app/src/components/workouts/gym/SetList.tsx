import { Fragment, forwardRef, memo, useCallback, useEffect, useImperativeHandle, useRef, useState, type ComponentRef, type RefObject } from 'react'
import { Image, Platform, Pressable, ScrollView, Text, View, useWindowDimensions, type ScrollViewInstance } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { router, type Href } from 'expo-router'
import { useShallow } from 'zustand/react/shallow'
import { shortExerciseName,
  displayWeight, exerciseDone, formatDuration, formatRpe, groupColorIndex, groupOf, lastSetFor, lastTimeWords, metersToDisplay, needsWeight,
  currentRound, totalRounds, paceLabel, removableSet, restLabel, setOrdinals, setsBefore, shownTarget, trackingTypeOf, useTranslation,
} from '@lyftr/shared'
import { Menu, type MenuItem } from '../../ui'
import { ChevronDown, Info, Minus, Plus, ChevronUp, Ellipsis } from '../../ui/icons'
import { WEB_BUTTON, interactive } from '../../ui/interaction'
import { linkProps } from '../../ui/link'
import { GUTTER } from '../../ui/ContentColumn'
import { PLATE } from '../../ui/objects/hues'
import { useTheme } from '../../../theme/useTheme'
import { useSettingsStore, useWorkoutSession } from '../../../lib/lyftr'
import { useLastTimes } from '../../../lib/useLastTime'
import { useSessionLifter, useWeightTip } from '../../../lib/useSessionLifter'
import { SetFields, WarmupMark, type SetField, type SetFieldsHandle } from '../SetFields'
import { setOrdinalInline, setOrdinalLabel } from '../SetOptionsSheet'
import { SupersetBlock, SupersetConnector, SupersetRestFooter } from '../superset'
import { HowToCard, WeightTip } from '../HowToCard'
import { ExerciseQueueRow } from '../ExerciseQueueRow'
import { useRevealNext } from '../useRevealNext'
import { useKeyboardUp } from '../../ui/KeyboardAvoid'
import { useContextPad, useOwnKeys, usePadState } from '../../ui/Pad'
import { DISC } from './art'
import { memberTag, plateColour, shownSet } from './model'
import { useIsNewBest } from './moments'
import { useRunningSeconds } from './useRunningSeconds'
import { shortWords } from './words'
import { writeSetValue } from './useGymPad'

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
  onRemoveSet: (exIdx: number, setIdx: number) => void
  onNote: (exIdx: number) => void
  onAddExercise: () => void
}

export interface SetListHandle { focus: (exIdx: number, setIdx: number, field: SetField) => void }

type Register = (key: string, handle: SetFieldsHandle | null) => void
type ViewRef = ComponentRef<typeof View>

const PINNED = 44
/** Narrower than this, a set's row has not the room for last time's words beside its fields. */
const NARROW = 375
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

const SetRow = memo(function SetRow({ exIdx, setIdx, unit, actions, register, onNext, currentRef, last }: {
  exIdx: number
  setIdx: number
  unit: string
  actions: SetListActions
  register: Register
  onNext: (exIdx: number, setIdx: number) => void
  currentRef: RefObject<ViewRef | null>
  /** Last time's numbers for this set, where they are not said above it. */
  last: string
}) {
  const { t } = useTranslation()
  const { isDark, accent } = useTheme()
  const ink = PLATE[isDark ? 'dark' : 'light']
  const { fontScale, width } = useWindowDimensions()
  const large = fontScale >= 1.3
  // On a narrow phone the row has no room beside the number for last time: it goes under, full size.
  const under = large || width < NARROW
  const set = useWorkoutSession((s) => s.session?.exercises[exIdx]?.sets[setIdx])
  const ord = useWorkoutSession(useShallow((s) => setOrdinals(s.session?.exercises[exIdx]?.sets ?? [])[setIdx]))
  const current = useWorkoutSession((s) => s.gymExIdx === exIdx && shownSet(s.session?.exercises[exIdx]?.sets ?? [], s.gymSetIdx, null).setIdx === setIdx)
  const colour = useWorkoutSession((s) => (s.session?.exercises[exIdx] ? plateColour(s.session.exercises, exIdx, s.session.exercises[exIdx].sets[setIdx]?.is_warmup) : 'bright'))
  const best = useIsNewBest(`${exIdx}:${setIdx}`)
  const ref = useCallback((r: SetFieldsHandle | null) => register(`${exIdx}:${setIdx}`, r), [register, exIdx, setIdx])
  const row = at(exIdx)
  if (!set || !row || !ord) return null

  const type = trackingTypeOf(row.exercise)
  const name = row.exercise.name
  const labelArgs = { set: setOrdinalInline(t, ord), name }
  const planned = shownTarget(set)
  const asksWeight = current && !(set.target_weight > 0) && needsWeight(row.exercise)
  const caption = [
    type === 'distance_time' ? paceLabel(set.distance ?? 0, set.duration ?? 0, unit) : '',
    set.rpe ? t('workouts.set.rpeValue', { value: formatRpe(set.rpe) }) : '',
    // The clock stands where the goal was.
    set.timer_started_at != null && planned.target_duration ? t('gym.timer.goal', { time: formatDuration(planned.target_duration) }) : '',
  ].filter(Boolean).join(' · ')
  const running = set.timer_started_at != null

  const about = (
    <View testID="gym-row-about" className={under ? 'w-full flex-row flex-wrap gap-x-3 pl-9' : 'min-w-0 flex-1 pr-1'}>
      {best ? <Text testID="gym-list-best" numberOfLines={2} className="font-sans-bold text-[12px] leading-4" style={{ color: accent }}>{t('gym.best.title')}</Text> : null}
      {last && !best ? <Text testID="last-time" numberOfLines={1} accessibilityLabel={t('gym.list.lastTime', { value: last })} className="font-sans text-[12px] leading-4" style={{ color: ink.quiet, fontVariant: ['tabular-nums'] }}>{last}</Text> : null}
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
      {under ? <View className="flex-1" /> : about}
      <View className="flex-row items-center gap-1" style={large ? { flex: 6 } : { width: type === 'weight_reps' || type === 'time_weight' || type === 'distance_time' ? 184 : 110 }}>
        {running ? <RunningClock since={set.timer_started_at!} base={set.duration ?? 0} label={t('gym.labels.time')} /> : (
          <SetFields
            ref={ref}
            look={PLATE_LOOK}
            type={type}
            unit={unit}
            value={{ weight: displayWeight(set.actual_weight, unit), reps: set.actual_reps, duration: set.duration, distance: set.distance }}
            onChange={(field, v) => {
              actions.onFocusSet(exIdx, setIdx)
              writeSetValue(exIdx, setIdx, field, v)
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
            padRow={`${exIdx}:${setIdx}`}
            onPress={() => actions.onFocusSet(exIdx, setIdx)}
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
      {under ? about : null}
    </View>
  )
})

// The last set still to do goes. Its own reader, so a tick does not redraw the exercise.
function RemoveSet({ exIdx, name, onRemove }: { exIdx: number; name: string; onRemove: (exIdx: number, setIdx: number) => void }) {
  const { t } = useTranslation()
  const { accent } = useTheme()
  const spare = useWorkoutSession((s) => removableSet(s.session?.exercises[exIdx]?.sets ?? []))
  if (spare < 0) return null
  return (
    <Pressable
      testID={`gym-list-remove-set-${exIdx}`}
      onPress={() => onRemove(exIdx, spare)}
      accessibilityRole={WEB_BUTTON}
      accessibilityLabel={t('gym.list.removeSet', { name })}
      className="min-h-11 min-w-11 flex-row items-center gap-1 px-2 active:opacity-60"
    >
      <Minus size={16} color={accent} />
      <Text maxFontSizeMultiplier={1.6} className="font-sans-semibold text-sm" style={{ color: accent }}>{t('workouts.active.removeSetLast')}</Text>
    </Pressable>
  )
}

// One exercise: its name and menu, then its rows. It reads only what changes its own shape, so a
// tick redraws the ticked row and not this.
const Block = memo(function Block({ exIdx, unit, actions, register, onNext, currentRef, headerRef, guided, howToOpen, tipFor }: {
  exIdx: number
  unit: string
  actions: SetListActions
  register: Register
  onNext: (exIdx: number, setIdx: number) => void
  currentRef: RefObject<ViewRef | null>
  headerRef: RefObject<ViewRef | null>
  guided: boolean
  howToOpen: boolean
  tipFor: ReturnType<typeof useWeightTip>
}) {
  const { t } = useTranslation()
  const { isDark, colors, accent } = useTheme()
  const lastTimes = useLastTimes()
  const current = useWorkoutSession((s) => s.gymExIdx === exIdx)
  // Last time's numbers set by set, as one string, so a tick leaves it alone.
  const lasts = useWorkoutSession((s) => {
    const all = s.session?.exercises ?? []
    const r = all[exIdx]
    if (!r) return ''
    const before = setsBefore(all, exIdx)
    return r.sets.map((_, j) => {
      const found = lastSetFor(lastTimes, r.exercise_id, r.sets, j, before)
      // In a unit not known yet nothing is said.
      return found && lastTimeWords(found, { unit, t }) ? shortWords({ ...found.set, duration: found.set.duration ?? 0, distance: found.set.distance ?? 0 }, unit, t) : ''
    }).join('|')
  })
  const notes = useWorkoutSession((s) => s.session?.exercises[exIdx]?.notes ?? '')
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
  const each = lasts.split('|')
  // Alike, or all but the last: said once, beside the name, and only the odd one says its own.
  const once = each[0] && (each.length === 1 || each.slice(0, -1).every((v) => v === each[0])) ? each[0] : ''

  return (
    <View testID={`gym-list-exercise-${exIdx}`} className="pb-1">
      <View ref={current ? headerRef : undefined} collapsable={false} className="min-h-11 flex-row items-center gap-2">
        {tag ? <View className="min-w-6 items-center rounded-full bg-tx-primary px-2 py-0.5"><Text className="font-sans-bold text-sm text-tx-inverse">{tag}</Text></View> : null}
        <View className="min-w-0 flex-1">
          <Pressable
            {...(Platform.OS === 'web' ? linkProps(href, open) : { onPress: open, accessibilityRole: NAME_ROLE })}
            className="min-h-11 justify-center active:opacity-60"
          >
            <Text numberOfLines={2} maxFontSizeMultiplier={1.6} className="font-display text-lg text-tx-primary">{shortExerciseName(row.exercise.name)}</Text>
          </Pressable>
          {once ? <Text testID="last-time" numberOfLines={1} accessibilityLabel={t('gym.list.lastTime', { value: once })} className="pb-1 font-sans text-[13px]" style={{ color: ink.quiet, fontVariant: ['tabular-nums'] }}>{t('gym.list.lastTime', { value: once })}</Text> : null}
        </View>
        <Pressable
          onPress={() => actions.onHowTo(exIdx)}
          accessibilityRole={WEB_BUTTON}
          accessibilityLabel={t('workouts.howTo.open', { name: row.exercise.name })}
          className="h-11 w-11 items-center justify-center rounded-xl active:opacity-60"
        >
          <Info size={18} color={colors.txMuted} />
        </Pressable>
        <Menu label={t('gym.list.more', { name: row.exercise.name })} title={shortExerciseName(row.exercise.name)} items={actions.menu(exIdx)}>
          <Ellipsis size={18} color={colors.txMuted} />
        </Menu>
      </View>
      {/* A new lifter's first workouts lead with how it is done and what to put on. */}
      {guided ? <HowToCard exercise={row.exercise} initiallyOpen={howToOpen} started={row.sets.some((s) => s.completed)} /> : null}
      {tip ? <WeightTip /> : null}
      {notes ? (
        <Pressable onPress={() => actions.onNote(exIdx)} accessibilityRole={WEB_BUTTON} accessibilityLabel={`${t('workouts.active.notes.label', { name: row.exercise.name })}: ${notes}`} className="min-h-11 justify-center px-2 active:opacity-60">
          <Text numberOfLines={2} className="font-sans text-sm text-tx-secondary">{notes}</Text>
        </Pressable>
      ) : null}
      {Array.from({ length: count }, (_, setIdx) => (
        <SetRow key={setIdx} exIdx={exIdx} setIdx={setIdx} unit={unit} actions={actions} register={register} onNext={onNext} currentRef={currentRef} last={each[setIdx] === (once || each[setIdx - 1]) ? '' : each[setIdx] ?? ''} />
      ))}
      <View className="flex-row flex-wrap gap-x-4">
        <Pressable
          onPress={() => actions.onAddSet(exIdx)}
          accessibilityRole={WEB_BUTTON}
          accessibilityLabel={t('gym.list.addSet', { name: row.exercise.name })}
          className="min-h-11 min-w-11 flex-row items-center gap-1 px-2 active:opacity-60"
        >
          <Plus size={16} color={accent} />
          <Text maxFontSizeMultiplier={1.6} className="font-sans-semibold text-sm" style={{ color: accent }}>{t('workouts.active.addSet')}</Text>
        </Pressable>
        <RemoveSet exIdx={exIdx} name={row.exercise.name} onRemove={actions.onRemoveSet} />
      </View>
      {!group ? <View className="mt-1 h-px" style={{ backgroundColor: ink.line }} /> : null}
    </View>
  )
})

// How far up the list fades out at its foot.
const FADE = 24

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
  const { nextRef, topRef, reveal } = useRevealNext(scroll, PINNED + 8, FADE + 4)
  // The row being typed stays over our keys, moved only when they would hide it: also in a browser, which
  // brings a field into sight before the keys are there. Measured from the list's own top, so a scroll
  // still under way does not mislead it.
  const own = useOwnKeys()
  const typing = usePadState(useContextPad(), (s) => (own ? s.at : null))
  useEffect(() => { reveal() }, [cursor, reveal])
  useEffect(() => { if (typing != null) reveal() }, [typing, reveal])
  // A screen reader types in a real field, with the phone's own keyboard: the row goes over that one, once
  // it is up. It may get there by focus alone, so the row is made the one in hand first.
  const keyboard = useKeyboardUp()
  const real = usePadState(useContextPad(), (s) => (own || !keyboard ? null : s.at))
  useEffect(() => {
    if (real == null) return
    const [exIdx, setIdx] = real.split(':').map(Number)
    actions.onFocusSet(exIdx, setIdx)
    const timer = setTimeout(reveal, 300)
    return () => clearTimeout(timer)
  }, [real, actions, reveal])
  // The name of the exercise in hand stays in sight once its own line has scrolled away.
  const headerRef = useRef<ViewRef | null>(null)
  const [away, setAway] = useState<'up' | 'down' | false>(false)
  const look = () => {
    const frame = scroll.current?.getNativeScrollRef?.() as ViewRef | null | undefined
    frame?.measureInWindow((_x, top, _w, height) => {
      headerRef.current?.measureInWindow((_hx, y, _hw, h) => setAway(y + h / 2 < top ? 'up' : y > top + height ? 'down' : false))
    })
  }
  const back = () => {
    topRef.current?.measureInWindow((_x, top) => {
      headerRef.current?.measureInWindow((_hx, y) => scroll.current?.scrollTo({ y: Math.max(0, y - top), animated: true }))
    })
  }
  const inHand = useWorkoutSession((s) => s.session?.exercises[s.gymExIdx]?.exercise.name ?? '')

  const fields = useRef(new Map<string, SetFieldsHandle>())
  const register = useCallback<Register>((key, h) => { if (h) fields.current.set(key, h); else fields.current.delete(key) }, [])
  const onNext = useCallback((exIdx: number, setIdx: number) => fields.current.get(`${exIdx}:${setIdx + 1}`)?.focus(), [])
  useImperativeHandle(handle, () => ({ focus: (exIdx, setIdx, field) => fields.current.get(`${exIdx}:${setIdx}`)?.focus(field) }), [])

  // In someone's first workouts one exercise is open and the others are a line each.
  const openIdx = useWorkoutSession((s) => Math.max(0, Math.min(s.gymExIdx, (s.session?.exercises.length ?? 1) - 1)))
  const nextUp = useWorkoutSession((s) => (s.session?.exercises ?? []).findIndex((e, i) => i > s.gymExIdx && !exerciseDone(e.sets)))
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
    <View className="flex-1">
    <ScrollView ref={scroll} testID="gym-set-list" className="flex-1" contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: 8 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} onScroll={look} scrollEventThrottle={100}>
      <View ref={topRef} collapsable={false} pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 1 }} />
      {stage.guided && ids.length > 0 ? <Text className="px-2 pb-1 font-sans text-sm text-tx-muted">{t('workouts.active.exerciseOf', { current: openIdx + 1, total: ids.length })}</Text> : null}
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
            headerRef={headerRef}
            guided={stage.guided}
            howToOpen={stage.howToOpen}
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
      <Pressable onPress={actions.onAddExercise} accessibilityRole={WEB_BUTTON} className="mt-2 min-h-11 flex-row items-center gap-1.5 self-center rounded-xl px-3 active:opacity-60">
        <Plus size={16} color={colors.txSecondary} />
        <Text className="font-sans-semibold text-sm text-tx-secondary">{t('workouts.active.addExercise')}</Text>
      </Pressable>
    </ScrollView>
    {/* What scrolls out at the foot fades away: cut in half over the rest clock it read as broken. */}
    <LinearGradient pointerEvents="none" colors={[`${colors.base}00`, colors.base]} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: FADE }} />
    {away ? (
      <Pressable
        testID="gym-pinned-name"
        onPress={back}
        accessibilityRole={WEB_BUTTON}
        accessibilityLabel={t('gym.list.backTo', { name: inHand })}
        className="flex-row items-center gap-1 border-b border-surface-border bg-surface-base px-3 active:opacity-70"
        style={{ position: 'absolute', top: 0, left: 0, right: 0, height: PINNED }}
      >
        {away === 'up' ? <ChevronUp size={16} color={colors.txSecondary} /> : <ChevronDown size={16} color={colors.txSecondary} />}
        <Text numberOfLines={1} maxFontSizeMultiplier={1.4} className="shrink font-display text-lg text-tx-primary">{t('gym.list.backTo', { name: shortExerciseName(inHand) })}</Text>
      </Pressable>
    ) : null}
    </View>
  )
}))
