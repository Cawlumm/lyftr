import { memo, useRef, useState, type ComponentRef, type RefObject } from 'react'
import { Platform, Pressable, Text, TextInput, View, type LayoutChangeEvent } from 'react-native'
import { router, type Href } from 'expo-router'
import { CheckCircle2, ChevronLeft, ChevronRight, Flag, Link2, Plus, Sparkles, Trash2, Unlink2, X, Repeat } from '../ui/icons'
import { displayToLbs, displayWeight, exerciseDone, exerciseSteps, formatDuration, formatRpe, lastSetFor, lastTimeWords, setsBefore, shownTarget, metersToDisplay, needsWeight, paceLabel, setOrdinals, setProgress, trackingTypeOf, useTranslation, type ActiveSessionExercise, type SetUpdateField } from '@lyftr/shared'
import { AppText, Menu, KEYBOARD_DONE_ID, type MenuItem } from '../ui'
import { Icon } from '../ui/Icon'
import { TOUCH_MIN, WEB_BUTTON, interactive, touchTarget } from '../ui/interaction'
import { linkProps } from '../ui/link'
import { ExerciseImage } from './ExerciseImage'
import { SetFields, WarmupMark, setColumnFlex, setColumnLabel, setFieldColumns, useNarrow, type SetField, type SetFieldsHandle } from './SetFields'
import { useTheme } from '../../theme/useTheme'
import { HowToCard, WeightTip } from './HowToCard'
import { SetCheck } from './SetCheck'
import { FinishHop } from './setMotion'
import { MuscleBadge } from './MuscleBadge'
import { ExerciseThumb, UpNextPill } from './superset'
import { SetOptionsButton, setOrdinalInline, setOrdinalLabel } from './SetOptionsSheet'
import { useLastTimes } from '../../lib/useLastTime'
import { useWorkoutSession } from '../../lib/lyftr'

const exerciseHref = (id: number) => `/workouts/exercise/${id}` as unknown as Href


interface Props {
  /** Position in the session — rendered as-is in callbacks so the owning screen
      doesn't bind a fresh closure per card (that would defeat the memo below and
      re-render every card on the per-second elapsed-time tick). */
  index: number
  ex: ActiveSessionExercise
  isActive: boolean
  isLast: boolean
  wUnit: string
  weightUnit: 'lbs' | 'kg'
  /** Reports the card's height; the screen works out positions from heights in order. */
  onCardLayout: (index: number, height: number) => void
  onRemoveExercise: (index: number) => void
  onNotesChange: (index: number, text: string) => void
  onAddSet: (index: number) => void
  onRemoveSet: (index: number, setIdx: number) => void
  onSetWarmup: (index: number, setIdx: number, on: boolean) => void
  onSetRpe: (index: number, setIdx: number, rpe: number | undefined) => void
  onUpdateSet: (index: number, setIdx: number, field: SetUpdateField, value: number) => void
  onCompleteSet: (index: number, setIdx: number) => void
  onJumpToExercise: (index: number) => void
  onRequestFinish: () => void
  /** Primitives, so the memo holds: set together when the exercise is in a superset. */
  supersetLetter?: string
  /** 1-based place inside the group. */
  supersetPosition?: number
  supersetTotal?: number
  /** From groupColorIndex. */
  supersetColorIndex?: number
  /** The member to do next in a round that is under way. */
  upNext?: boolean
  /** Both menu callbacks are stable, so the memo holds. Without onPairWith there is no menu. */
  onPairWith?: (index: number) => void
  onRemoveFromSuperset?: (index: number) => void
  onSwap?: (index: number) => void
  /** A new lifter's first workouts: the how-to and the sets lead, removing and notes step back. */
  guided?: boolean
  /** Where the how-to starts; it folds from there. */
  howToOpen?: boolean
  /** Shows how to pick a weight. */
  weightTip?: boolean
  /** Set, while this card is the active one, to what to do next: its next set, or the row under a finished exercise. */
  nextRef?: RefObject<ComponentRef<typeof View> | null>
}

// Not interactive: a status line for the set just ticked mid-round. The region is always
// mounted so a screen reader announces the text appearing inside it (web); native speaks it
// through announceForAccessibility from the caller.
export function SupersetStatusToast({ message }: { message: string | null }) {
  const { accent } = useTheme()
  return (
    <View
      pointerEvents="none"
      accessible
      role="status"
      accessibilityLiveRegion="polite"
      className="absolute bottom-3 left-3 right-3 z-50 items-center"
    >
      {message ? (
        <View className="max-w-full flex-row items-center gap-2 rounded-2xl border border-surface-border bg-surface-raised px-4 py-3 shadow-lg">
          <Icon icon={Sparkles} size={16} color={accent} />
          <AppText variant="bodySemibold" className="shrink">{message}</AppText>
        </View>
      ) : null}
    </View>
  )
}

// One exercise inside the active-workout screen: header (thumbnail · name ·
// muscle · remove) + notes + the live set table (reps/weight inputs + complete
// toggle) + prev/add-set/next-or-finish row. Extracted out of active.tsx and
// memoized so the screen's per-second elapsed-time re-render doesn't cascade
// into every exercise's ~2 TextInputs-per-set (same fix as ExerciseFormCard).
function ActiveExerciseCardBase({
  index, ex, isActive, isLast, wUnit, weightUnit,
  onCardLayout, onRemoveExercise, onNotesChange, onAddSet, onRemoveSet, onSetWarmup, onSetRpe, onUpdateSet, onCompleteSet,
  onJumpToExercise, onRequestFinish, supersetLetter, supersetPosition, supersetTotal,
  supersetColorIndex = 0, upNext = false, onPairWith, onRemoveFromSuperset, guided = false, howToOpen = false, weightTip = false, nextRef, onSwap,
}: Props) {
  const { t } = useTranslation()
  const { colors, accent } = useTheme()
  const type = trackingTypeOf(ex.exercise)
  const columns = setFieldColumns(type)
  const narrow = useNarrow()
  const lastTimes = useLastTimes()
  // A number, so a tick elsewhere does not redraw the card.
  const before = useWorkoutSession((s) => setsBefore(s.session?.exercises ?? [], index))
  const removeHit = touchTarget(36, 36)
  // The last field's "next" key lands on the next row's first input.
  const rowRefs = useRef<(SetFieldsHandle | null)[]>([])
  const allSetsComplete = exerciseDone(ex.sets)
  const progress = setProgress(ex.sets)
  const ordinals = setOrdinals(ex.sets)
  const inSuperset = !!supersetLetter && !!supersetPosition && !!supersetTotal
  const menuItems: MenuItem[] = [
    ...(onPairWith
      ? [inSuperset && onRemoveFromSuperset
          ? { label: t('workouts.superset.menuRemove', { letter: supersetLetter }), icon: Unlink2, onSelect: () => onRemoveFromSuperset(index) }
          : { label: t('workouts.superset.menuPair'), icon: Link2, onSelect: () => onPairWith(index) }]
      : []),
    ...(onSwap && !allSetsComplete ? [{ label: t('workouts.swap.action'), icon: Repeat, onSelect: () => onSwap(index) }] : []),
    // Beside the name, one stray tap would drop the exercise from someone's first workout.
    ...(guided ? [{ label: t('workouts.active.removeExercise'), icon: Trash2, destructive: true, onSelect: () => onRemoveExercise(index) }] : []),
  ]
  // Saved as it is typed: react-native-web never fires onEndEditing, and opening another exercise in
  // the guided list removes this card with the keyboard still up. The field keeps its own text, so
  // the session's copy never writes back into it.
  const [firstNotes] = useState(ex.notes)
  const notes = (
    <View className="px-4 pb-2">
      <TextInput
        defaultValue={firstNotes}
        onChangeText={(text) => onNotesChange(index, text)}
        placeholder={t('workouts.active.notes.placeholderMobile')}
        placeholderTextColor={colors.txMuted}
        className="min-h-11 font-sans text-xs text-tx-secondary"
        accessibilityLabel={t('workouts.active.notes.label', { name: ex.exercise.name })}
      />
    </View>
  )

  return (
    <View
      onLayout={(e: LayoutChangeEvent) => onCardLayout(index, e.nativeEvent.layout.height)}
      className={inSuperset
        ? `relative ${allSetsComplete ? 'bg-brand-500/5' : ''}`
        : `relative overflow-hidden rounded-2xl border ${allSetsComplete ? 'border-brand-500/30 bg-brand-500/5' : isActive ? 'border-brand-500/40 bg-surface-base' : 'border-surface-border bg-surface-base'}`}
    >
      {/* Header */}
      <View className="flex-row items-center gap-3 px-4 pb-3 pt-4">
        {inSuperset
          ? <ExerciseThumb url={ex.exercise.image_url} photo={{ exerciseId: ex.exercise_id, photoId: ex.exercise.photo_id }} tag={`${supersetLetter}${supersetPosition}`} colorIndex={supersetColorIndex} />
          : <ExerciseImage url={ex.exercise.image_url} photo={{ exerciseId: ex.exercise_id, photoId: ex.exercise.photo_id }} />}
        <Pressable style={{ minHeight: TOUCH_MIN }} className={`min-w-0 flex-1 ${interactive('rounded-lg hover:opacity-80')}`} {...(Platform.OS === 'web' ? linkProps(`/workouts/exercise/${ex.exercise_id}`, () => router.push(exerciseHref(ex.exercise_id))) : { onPress: () => router.push(exerciseHref(ex.exercise_id)) })}>
          <AppText variant="bodySemibold" numberOfLines={2}>{ex.exercise.name}</AppText>
          <View className={narrow ? 'mt-1 items-start gap-1' : 'mt-1 flex-row items-center gap-2'}>
            <MuscleBadge muscle={ex.exercise.muscle_group} />
            <AppText variant="caption" color="muted" style={{ fontVariant: ['tabular-nums'] }}>{t('workouts.active.setProgress', { done: progress.done, total: progress.total })}</AppText>
          </View>
          {upNext ? (
            <View className="mt-1 self-start"><UpNextPill colorIndex={supersetColorIndex} /></View>
          ) : null}
        </Pressable>
        {menuItems.length > 0 ? (
          <Menu label={t('gym.menu.more')} items={menuItems} title={ex.exercise.name} />
        ) : null}
        {/* The margin takes back the row's gap while there is nothing in it. */}
        <View className={guided && !allSetsComplete ? '-ml-3' : ''}>
          <FinishHop sets={ex.sets}>
            {allSetsComplete ? (
              <View className="h-8 w-8 items-center justify-center rounded-full bg-primary">
                <CheckCircle2 size={18} color="#ffffff" />
              </View>
            ) : guided ? null : (
              <Pressable onPress={() => onRemoveExercise(index)} accessibilityRole={WEB_BUTTON} accessibilityLabel={t('workouts.active.removeExercise')} style={removeHit.style} className={removeHit.outer}>
                <View className={`h-9 w-9 items-center justify-center rounded-xl group-active/hit:bg-error-500/10 group-hover/hit:bg-error-500/10 ${removeHit.inner}`}>
                  <X size={16} color={colors.txMuted} />
                </View>
              </Pressable>
            )}
          </FinishHop>
        </View>
      </View>

      {weightTip || exerciseSteps(ex.exercise).length > 0 ? (
        <View className={`gap-2.5 px-4 ${guided ? 'pb-4' : 'pb-1'}`}>
          <HowToCard exercise={ex.exercise} initiallyOpen={howToOpen} started={ex.sets.some((s) => s.completed)} />
          {weightTip ? <WeightTip /> : null}
        </View>
      ) : null}

      {guided ? null : notes}

      {/* Sets */}
      <View className="gap-2 px-3 pb-3">
        {/* px-px = the 1px border each set row draws, so every header cell sits over its column. */}
        <View className={`flex-row items-center px-px ${narrow ? 'gap-1' : 'gap-2'}`}>
          <View className={`${narrow ? 'w-7' : 'w-8'} items-center`}><AppText variant="caption" color="muted" numberOfLines={1}>{t('workouts.active.columns.set')}</AppText></View>
          {columns.map((f) => (
            <View key={f} className="min-w-0 items-center" style={{ flex: setColumnFlex(f) }}><AppText variant="caption" color="muted" numberOfLines={1}>{setColumnLabel(f, wUnit, t, narrow)}</AppText></View>
          ))}
          <View className={`${narrow ? 'w-11' : 'w-12'} items-center`}><AppText variant="caption" color="muted" numberOfLines={1}>{t('workouts.active.columns.done')}</AppText></View>
          <View className="ml-1 w-9" />
        </View>
        {ex.sets.map((set, setIdx) => {
          const isNextSet = isActive && !set.completed && ex.sets.slice(0, setIdx).every((s) => s.completed)
          const asksWeight = isNextSet && !(set.target_weight > 0) && needsWeight(ex.exercise)
          const ord = ordinals[setIdx]
          const labelArgs = { set: setOrdinalInline(t, ord), name: ex.exercise.name }
          const last = lastTimeWords(lastSetFor(lastTimes, ex.exercise_id, ex.sets, setIdx, before), { unit: wUnit, t })
          const planned = shownTarget(set)
          const caption = [
            type === 'distance_time' ? paceLabel(set.distance ?? 0, set.duration ?? 0, wUnit) : '',
            set.rpe ? t('workouts.set.rpeValue', { value: formatRpe(set.rpe) }) : '',
          ].filter(Boolean).join(' · ')
          return (
            <View
              key={setIdx}
              ref={isNextSet ? nextRef : undefined}
              className={`rounded-xl border ${set.completed ? 'border-brand-500/20 bg-brand-500/10' : isNextSet ? 'border-brand-500/60 bg-surface-muted/30' : 'border-surface-border/60 bg-surface-muted/30'}`}
            >
            <View className={`flex-row items-center ${narrow ? 'gap-1' : 'gap-2'}`}>
              <View className={`${narrow ? 'w-7' : 'w-8'} items-center py-3`}>
                {set.is_warmup ? <WarmupMark label={setOrdinalLabel(t, ord)} /> : (
                  <Text accessibilityLabel={setOrdinalLabel(t, ord)} className="font-sans-bold text-sm" style={{ color: set.completed || isNextSet ? accent : colors.txMuted, fontVariant: ['tabular-nums'] }}>{ord.ordinal}</Text>
                )}
              </View>
              <SetFields
                ref={(r) => { rowRefs.current[setIdx] = r }}
                type={type}
                unit={wUnit}
                disabled={set.completed}
                value={{
                  weight: displayWeight(set.actual_weight, wUnit),
                  reps: set.actual_reps,
                  duration: set.duration,
                  distance: set.distance,
                }}
                onChange={(field: SetField, v: number) => {
                  if (field === 'reps') onUpdateSet(index, setIdx, 'actual_reps', v)
                  else if (field === 'weight') onUpdateSet(index, setIdx, 'actual_weight', displayToLbs(v, weightUnit))
                  else onUpdateSet(index, setIdx, field, v)
                }}
                placeholders={{
                  reps: set.target_reps > 0 ? String(set.target_reps) : '–',
                  weight: set.target_weight > 0 ? String(displayWeight(set.target_weight, wUnit)) : asksWeight ? t('workouts.active.addWeight') : '–',
                  duration: planned.target_duration ? formatDuration(planned.target_duration) : undefined,
                  distance: planned.target_distance ? String(Math.round(metersToDisplay(planned.target_distance, wUnit) * 100) / 100) : '–',
                }}
                invites={{ weight: asksWeight }}
                labels={{
                  reps: t('workouts.active.repsLabel', labelArgs),
                  weight: t('workouts.active.weightLabel', labelArgs),
                  duration: t('workouts.active.timeLabel', labelArgs),
                  distance: t('workouts.active.distanceLabel', labelArgs),
                }}
                inputAccessoryViewID={KEYBOARD_DONE_ID}
                onNext={setIdx < ex.sets.length - 1 ? () => rowRefs.current[setIdx + 1]?.focus() : undefined}
              />
              <SetCheck
                completed={set.completed}
                next={isNextSet}
                narrow={narrow}
                onPress={() => onCompleteSet(index, setIdx)}
                label={t(set.completed ? 'workouts.active.completedSet' : 'workouts.active.completeSet', labelArgs)}
              />
              <View className="ml-1">
              <SetOptionsButton
                variant="icon"
                setLabel={setOrdinalLabel(t, ord)}
                exerciseName={ex.exercise.name}
                isWarmup={!!set.is_warmup}
                rpe={set.rpe}
                onWarmupChange={(on) => onSetWarmup(index, setIdx, on)}
                onRpeChange={(v) => onSetRpe(index, setIdx, v)}
                onRemove={() => onRemoveSet(index, setIdx)}
              />
              </View>
            </View>
            {last ? (
              <AppText variant="caption" color="muted" testID="last-time" accessibilityLabel={last.label} className={`px-3 ${caption || type === 'distance_time' ? '' : 'pb-2'}`} style={{ fontVariant: ['tabular-nums'] }}>{last.text}</AppText>
            ) : null}
            {caption || type === 'distance_time' ? (
              // Pace appears as soon as distance and time are both typed; its line is held from the
              // start so the row does not grow under the finger mid-entry.
              <AppText variant="caption" color="muted" className="min-h-6 px-3 pb-2" style={{ fontVariant: ['tabular-nums'] }}>{caption}</AppText>
            ) : null}
            </View>
          )
        })}

        {/* Add Set / Prev / Next / Finish */}
        <View ref={isActive && ex.sets.every((s) => s.completed) ? nextRef : undefined} className="mt-1 flex-row gap-2">
          {isActive && index > 0 ? (
            <Pressable onPress={() => onJumpToExercise(index - 1)} accessibilityRole={WEB_BUTTON} accessibilityLabel={t('workouts.active.previous')} className={`min-h-11 min-w-11 items-center justify-center rounded-xl border border-surface-border bg-surface-muted px-3 py-2.5 active:scale-95 ${interactive('hover:bg-surface-border')}`}>
              <ChevronLeft size={16} color={colors.txSecondary} />
            </Pressable>
          ) : null}
          <Pressable onPress={() => onAddSet(index)} accessibilityRole={WEB_BUTTON} className={`min-h-11 flex-1 flex-row items-center justify-center gap-1.5 rounded-xl border border-dashed border-surface-border py-2.5 active:opacity-60 ${interactive('hover:bg-surface-muted')}`}>
            <Plus size={14} color={colors.txMuted} />
            <Text className="font-sans-semibold text-xs text-tx-muted">{t('workouts.active.addSet')}</Text>
          </Pressable>
          {isActive && !isLast ? (
            <Pressable onPress={() => onJumpToExercise(index + 1)} accessibilityRole={WEB_BUTTON} className={`min-h-11 flex-row items-center justify-center gap-1 rounded-xl px-3 py-2.5 active:scale-95 ${allSetsComplete ? 'bg-primary' : 'border border-surface-border bg-surface-muted'} ${interactive(allSetsComplete ? 'hover:bg-primary-hover' : 'hover:bg-surface-border')}`}>
              <Text className={`font-sans-semibold text-xs ${allSetsComplete ? 'text-white' : 'text-tx-secondary'}`}>{t('workouts.active.next')}</Text>
              <ChevronRight size={14} color={allSetsComplete ? '#ffffff' : colors.txSecondary} />
            </Pressable>
          ) : null}
          {isActive && isLast ? (
            <Pressable onPress={onRequestFinish} accessibilityRole={WEB_BUTTON} className={`min-h-11 flex-row items-center justify-center gap-1 rounded-xl px-3 py-2.5 active:scale-95 ${allSetsComplete ? 'bg-primary' : 'border border-surface-border bg-surface-muted'} ${interactive(allSetsComplete ? 'hover:bg-primary-hover' : 'hover:bg-surface-border')}`}>
              <Flag size={14} color={allSetsComplete ? '#ffffff' : colors.txSecondary} />
              <Text className={`font-sans-semibold text-xs ${allSetsComplete ? 'text-white' : 'text-tx-secondary'}`}>{t('workouts.active.finish')}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      {guided ? notes : null}
    </View>
  )
}

export const ActiveExerciseCard = memo(ActiveExerciseCardBase)
