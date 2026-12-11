import { useCallback, useEffect, useRef, useState } from 'react'
import { Platform, Pressable, ScrollView, Text, View, type ScrollViewInstance } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import {
  AlertCircle, ArrowLeft, CalendarDays, Clock, Dumbbell, FileText, Plus, Zap,
} from '../../../../src/components/ui/icons'
import { useAsyncAction, moveItem, normaliseSupersets, occurrenceKeys, dayToInstant, weightShort, apiSetToForm, formSetToReq, formSummary, newFormSet, removeFormSet, setFormSetRpe, setFormSetWarmup, type FormSet, type Exercise, workoutDay, uiMessage, useTranslation, type UiMessage } from '@lyftr/shared'
import { AppText, Button, DateInput, EmptyState, ErrorState, Field, IconButton, Loading, Screen, scrollBleed } from '../../../../src/components/ui'
import { FieldHeader, FieldTitle, RequiredLegend } from '../../../../src/components/ui/FieldHeader'
import { TOUCH_MIN, interactive, touchTarget } from '../../../../src/components/ui/interaction'

// Wider than 44 and 32 tall, so only the height is padded.
const ADD_HIT = touchTarget(TOUCH_MIN, 32)
import { ExerciseFormList } from '../../../../src/components/workouts/ExerciseFormCard'
import { useNarrow } from '../../../../src/components/workouts/SetFields'
import { DurationField } from '../../../../src/components/workouts/DurationField'
import { ExercisePicker } from '../../../../src/components/workouts/ExercisePicker'
import { ReorderButton, ReorderExercisesSheet } from '../../../../src/components/workouts/ReorderExercisesSheet'
import { KeyboardDoneAccessory } from '../../../../src/components/ui/KeyboardDoneAccessory'
import { KeyboardAvoid } from '../../../../src/components/ui/KeyboardAvoid'
import { client, useSettingsStore } from '../../../../src/lib/lyftr'
import { useSettingsReady } from '../../../../src/lib/useSettingsReady'
import { useBreakpoint } from '../../../../src/lib/useBreakpoint'
import { useMotion } from '../../../../src/lib/useMotion'
import { useTheme } from '../../../../src/theme/useTheme'

// Edit-form shape. Mobile is a superset of web's edit form: it lets you correct the
// workout's `date` (local YYYY-MM-DD) and per-exercise `rest_seconds` too. Weights/
// duration in DISPLAY units; converted on submit.
interface WorkoutFormData {
  name: string
  notes: string
  date: string
  duration: number
  exercises: {
    exercise_id: number
    notes: string
    rest_seconds: number
    superset_group?: number | null
    sets: FormSet[]
  }[]
}

// One accessory bar per screen — unique ID so a stacked log screen's bar can't clash.
const KEYPAD_DONE_ID = 'workout-edit-keypad-done'

// started_at (full ISO timestamp) ⇄ the DateInput's local calendar date. Editing the
// date should only move the *day* — the original time-of-day is preserved so a
// workout logged at 6pm doesn't jump to midnight just because the date was touched.


export default function EditWorkout() {
  const { t } = useTranslation()
  const { id } = useLocalSearchParams<{ id: string }>()
  const settings = useSettingsStore((s) => s.settings)
  const settingsGate = useSettingsReady()
  const wUnit = weightShort(settings.weight_unit)
  const { brand, accent, isDark } = useTheme()
  const { lg } = useBreakpoint()
  // Below 360 the half-width duration stepper has no room for three digits and "min": stack Date and Duration.
  const narrow = useNarrow()
  // Web from lg: the scalar facts share one row and the actions size to their labels.
  const wide = Platform.OS === 'web' && lg
  // The browser does not drop smooth scrolling for reduced motion on its own; native keeps
  // the animated scroll it always had.
  const { reduced } = useMotion()
  const smooth = !(Platform.OS === 'web' && reduced)

  const [showPicker, setShowPicker] = useState(false)
  const [showReorder, setShowReorder] = useState(false)
  const [initialLoading, setInitialLoading] = useState(true)
  // Only what the FORM can say before anything is sent. What the SERVER says lives
  // on `save` below; both render in the same alert. Both messages here are a UiMessage
  // rather than a sentence, so they follow a language switch.
  const [error, setError] = useState<UiMessage | null>(null)
  // Separate from `error`, which is this form's own validation. A load that never
  // arrived is not a missing field — there is nothing to edit.
  const [loadError, setLoadError] = useState<UiMessage | null>(null)
  const [retryKey, setRetryKey] = useState(0)
  const [pickerExercises, setPickerExercises] = useState<Record<number, Exercise>>({})
  const [formData, setFormData] = useState<WorkoutFormData>({ name: '', notes: '', date: '', duration: 0, exercises: [] })
  const [originalStartedAt, setOriginalStartedAt] = useState('')
  const scrollRef = useRef<ScrollViewInstance>(null)


  useEffect(() => {
    const workoutId = Number(id)
    if (!workoutId) {
      router.replace('/workouts')
      return
    }
    // A cold load reaches here before settings do, and seeding with the lb default shows lbs as
    // kg (and saving multiplies them). Wait for the real unit; a failed read is a load error.
    if (!settingsGate.ready) return
    client.workoutAPI.get(workoutId)
      .then((workout) => {
        const map: Record<number, Exercise> = {}
        ;(workout.exercises || []).forEach((ex) => { map[ex.exercise_id] = ex.exercise })
        setPickerExercises(map)
        // Keep the original timestamp so an untouched date round-trips exactly; the
        // date field only overrides the day-of when the user changes it.
        const startedAt = workout.started_at || new Date().toISOString()
        setOriginalStartedAt(startedAt)
        setFormData({
          name: workout.name,
          notes: workout.notes || '',
          // The day the workout was recorded at, from its own offset — not the day
          // the device would put that instant on now. Prefilling the latter and
          // saving it would move the workout for anyone viewing from another zone.
          date: workoutDay(workout),
          duration: Math.round(workout.duration / 60),
          exercises: (workout.exercises || []).map((ex) => ({
            exercise_id: ex.exercise_id,
            notes: ex.notes || '',
            rest_seconds: ex.rest_seconds ?? (settings.rest_seconds_default ?? 90),
            superset_group: ex.superset_group ?? null,
            sets: (ex.sets || []).map((s) => apiSetToForm(s, settings.weight_unit)),
          })),
        })
      })
      .catch((err) => setLoadError({ key: 'errors.unknown', cause: err }))
      .finally(() => setInitialLoading(false))
    // The unit is read once to seed; a later change must not re-seed over the user's edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, retryKey, settingsGate.ready])

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/workouts'))

  const addExercise = (exercise: Exercise) => {
    setPickerExercises((prev) => ({ ...prev, [exercise.id]: exercise }))
    setFormData((prev) => ({
      ...prev,
      exercises: [
        ...prev.exercises,
        {
          exercise_id: exercise.id,
          notes: '',
          rest_seconds: settings.rest_seconds_default ?? 90,
          superset_group: null,
          sets: [newFormSet(1)],
        },
      ],
    }))
    setShowPicker(false)
    setError(null)
  }

  // Stable + immutable so the memoized ExerciseFormCard only re-renders the edited card,
  // not all N of them, on each keystroke/tap. See the matching note in new.tsx.
  const removeExercise = useCallback((index: number) =>
    setFormData((prev) => ({ ...prev, exercises: normaliseSupersets(prev.exercises.filter((_, i) => i !== index)) })), [])

  const addSet = useCallback((exIdx: number) => {
    setFormData((prev) => ({
      ...prev,
      exercises: prev.exercises.map((ex, i) =>
        i !== exIdx ? ex : { ...ex, sets: [...ex.sets, newFormSet(ex.sets.length + 1)] }),
    }))
  }, [])

  const removeSet = useCallback((exIdx: number, setIdx: number) => {
    setFormData((prev) => ({
      ...prev,
      exercises: prev.exercises.map((ex, i) =>
        i !== exIdx ? ex : { ...ex, sets: removeFormSet(ex.sets, setIdx) }),
    }))
  }, [])

  const setSetWarmup = useCallback((exIdx: number, setIdx: number, on: boolean) => {
    setFormData((prev) => ({
      ...prev,
      exercises: prev.exercises.map((ex, i) => (i !== exIdx ? ex : { ...ex, sets: setFormSetWarmup(ex.sets, setIdx, on) })),
    }))
  }, [])

  const setSetRpe = useCallback((exIdx: number, setIdx: number, rpe: number | undefined) => {
    setFormData((prev) => ({
      ...prev,
      exercises: prev.exercises.map((ex, i) => (i !== exIdx ? ex : { ...ex, sets: setFormSetRpe(ex.sets, setIdx, rpe) })),
    }))
  }, [])

  const updateSet = useCallback((exIdx: number, setIdx: number, field: 'reps' | 'weight' | 'duration' | 'distance', value: string) => {
    setFormData((prev) => ({
      ...prev,
      exercises: prev.exercises.map((ex, i) =>
        i !== exIdx ? ex : {
          ...ex,
          sets: ex.sets.map((s, j) => (j !== setIdx ? s : { ...s, [field]: Number(value) || 0 })),
        }),
    }))
  }, [])

  const openReorder = useCallback(() => setShowReorder(true), [])

  const rewriteExercises = useCallback((fn: (rows: WorkoutFormData['exercises']) => WorkoutFormData['exercises']) =>
    setFormData((prev) => ({ ...prev, exercises: fn(prev.exercises) })), [])
  const moveExercise = useCallback((from: number, to: number) =>
    setFormData((prev) => ({ ...prev, exercises: normaliseSupersets(moveItem(prev.exercises, from, to)) })), [])

  const setExRest = useCallback((exIdx: number, secs: number) => {
    setFormData((prev) => ({
      ...prev,
      exercises: prev.exercises.map((ex, i) => (i !== exIdx ? ex : { ...ex, rest_seconds: secs })),
    }))
  }, [])

  const updateExNotes = useCallback((exIdx: number, text: string) => {
    setFormData((prev) => ({
      ...prev,
      exercises: prev.exercises.map((ex, i) => (i !== exIdx ? ex : { ...ex, notes: text })),
    }))
  }, [])

  const save = useAsyncAction(async () => {
    const payload = {
    ...formData,
    duration: formData.duration * 60,
    // Move only the day; keep the logged time-of-day from the original timestamp.
    started_at: formData.date
    ? dayToInstant(formData.date, originalStartedAt || undefined)
    : originalStartedAt || new Date().toISOString(),
    exercises: formData.exercises.map((ex) => ({
    ...ex,
    sets: ex.sets.map((s) => formSetToReq(s, settings.weight_unit)),
    })),
    }
    await client.workoutAPI.update(Number(id), payload)
    // Web navigates to /workouts. Pop past the (stale) detail screen back to the
    // list — the detail refetches on next visit; the list reloads on focus.
    router.dismissTo('/workouts')
  }, t('workouts.form.updateFailed'))

  useEffect(() => {
    if (error) scrollRef.current?.scrollTo({ y: 0, animated: smooth })
  }, [error, smooth])

  useEffect(() => {
    if (save.failureKey) scrollRef.current?.scrollTo({ y: 0, animated: smooth })
  }, [save.failureKey, smooth])

  const handleSubmit = async () => {
    if (!formData.name.trim()) { setError({ key: 'workouts.form.errors.nameRequired' }); return }
    if (formData.exercises.length === 0) { setError({ key: 'workouts.form.errors.noExercises' }); return }
    setError(null)
    void save.run()
  }

  if (settingsGate.retrying) return <Loading />
  const settingsError: UiMessage | null = settingsGate.failed ? { key: 'errors.unknown' } : null
  const shownLoadError = loadError ?? settingsError
  if (shownLoadError) {
    return (
      <Screen maxWidth="medium">
        <ErrorState
          size="page"
          title={t('workouts.detail.loadFailed')}
          message={uiMessage(shownLoadError)}
          onRetry={settingsError ? settingsGate.retry : () => { setLoadError(null); setInitialLoading(true); setRetryKey((k) => k + 1) }}
          secondary={<Button title={t('workouts.detail.backToWorkouts')} variant="secondary" onPress={goBack} />}
        />
      </Screen>
    )
  }

  if (initialLoading) return <Loading />


  const selectedIds = formData.exercises.map((e) => e.exercise_id)
  const rowKeys = occurrenceKeys(selectedIds)
  const { exerciseCount, setCount, volume } = formSummary(formData.exercises, settings.weight_unit)
  const counts = {
    exercises: t('common.count.exercises', { count: exerciseCount }),
    sets: t('common.count.sets', { count: setCount }),
  }
  const summary = volume > 0
    ? t('workouts.form.summaryWithWeight', { ...counts, weight: volume, unit: wUnit })
    : t('workouts.form.summary', counts)

  return (
    <Screen maxWidth="medium">
      <KeyboardAvoid androidOnly>
      <ScrollView
        ref={scrollRef}
        style={scrollBleed} showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24 }}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        // Drag-to-dismiss the keyboard: 'interactive' (finger-tracked) is iOS-only;
        // Android falls back to dismiss-on-drag-start.
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      >
        <View className="gap-6 py-4">
          <View className="flex-row items-center gap-3">
            <IconButton icon={ArrowLeft} label={t('common.back')} variant="ghost" size="md" onPress={goBack} />
            <View>
              <AppText variant="title">{t('workouts.form.editTitle')}</AppText>
              <AppText variant="caption" color="muted">{summary}</AppText>
            </View>
          </View>

          <RequiredLegend />

          {error || save.error ? (
            <View role={Platform.OS === 'web' ? 'alert' : undefined} className="flex-row items-center gap-2 rounded-xl border border-error-500/20 bg-error-500/10 p-4">
              <AlertCircle size={16} color={isDark ? brand.errorSoft : brand.error} />
              <AppText variant="body" color="error" className="flex-1">{error ? uiMessage(error) : save.error}</AppText>
            </View>
          ) : null}

          <View className={wide ? 'flex-row gap-4' : 'gap-6'}>
            <View className={wide ? 'flex-1' : ''}>
              <FieldHeader icon={Dumbbell} label={t('workouts.form.name')} requiredInput />
              <Field
                // The header above is not tied to the input in the DOM, so web names it here.
                accessibilityLabel={Platform.OS === 'web' ? t('workouts.form.name') : undefined}
                required
                value={formData.name}
                onChangeText={(text) => setFormData((prev) => ({ ...prev, name: text }))}
              />
            </View>

            {/* Date + duration share a row (matches the Log form). Editing the date only
                shifts the day; the original time-of-day is preserved on submit. */}
            <View className={narrow ? 'gap-3' : 'flex-row gap-3'}>
              <View className={wide ? 'w-44' : narrow ? '' : 'flex-[2]'}>
                <FieldHeader icon={CalendarDays} label={t('workouts.form.date')} />
                <DateInput
                  value={formData.date}
                  onChange={(d) => setFormData((prev) => ({ ...prev, date: d }))}
                  maximumDate={new Date()}
                />
              </View>
              <View className={wide ? 'w-36' : narrow ? '' : 'flex-1'}>
                {/* "min" already rides the value, so the label stays just "Duration". */}
                <FieldHeader icon={Clock} label={t('workouts.form.duration')} />
                <DurationField
                  value={formData.duration}
                  onChange={(m) => setFormData((prev) => ({ ...prev, duration: m }))}
                  inputAccessoryViewID={KEYPAD_DONE_ID}
                />
              </View>
            </View>
          </View>

          <View>
            <FieldHeader icon={FileText} label={t('common.notes')} />
            <Field
              accessibilityLabel={Platform.OS === 'web' ? t('common.notes') : undefined}
              value={formData.notes}
              onChangeText={(text) => setFormData((prev) => ({ ...prev, notes: text }))}
              multiline
            />
          </View>

          {/* No summary strip — the header caption already carries exercises · sets · total. */}
          <View>
            {/* Wraps where the label and both buttons do not fit one row (a phone in Spanish):
                the buttons drop to their own row, still on the right. */}
            <View className="mb-3 flex-row flex-wrap items-center justify-between gap-x-2 gap-y-2.5">
              <View className="flex-row items-center gap-2">
                <FieldTitle icon={Zap} label={t('workouts.form.exercises')} required />
              </View>
              <View className="ml-auto flex-row items-center gap-2">
                {formData.exercises.length > 1 ? <ReorderButton onPress={openReorder} size="compact" /> : null}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setShowPicker(true)}
                  style={ADD_HIT.style}
                  className={`active:scale-95 ${ADD_HIT.outer}`}
                >
                  <View className={`flex-row items-center gap-1.5 rounded-lg bg-primary px-3 py-2 group-hover/hit:bg-primary-hover ${ADD_HIT.inner}`}>
                    <Plus size={13} color="#ffffff" />
                    <Text className="font-sans-semibold text-xs text-white">{t('common.addExercise')}</Text>
                  </View>
                </Pressable>
              </View>
            </View>

            {formData.exercises.length === 0 && (
              <View className="rounded-2xl border border-dashed border-surface-border">
                <EmptyState
                  compact
                  icon={Dumbbell}
                  title={t('workouts.form.empty.editTitle')}
                  subtitle={t('workouts.form.empty.editHint')}
                />
              </View>
            )}

            <View className="gap-4">
              <ExerciseFormList
                exercises={formData.exercises}
                rowKeys={rowKeys}
                pickerExercises={pickerExercises}
                unit={wUnit}
                onRewrite={rewriteExercises}
                onRemove={removeExercise}
                onNotesChange={updateExNotes}
                onAddSet={addSet}
                onRemoveSet={removeSet}
                onSetWarmup={setSetWarmup}
                onSetRpe={setSetRpe}
                onUpdateSet={updateSet}
                onRestChange={setExRest}
                inputAccessoryViewID={KEYPAD_DONE_ID}
                typedSets
              />
              {/* Thumb-zone duplicate of Add Exercise: the header button scrolls away
                  as cards stack up, so the "next exercise" tap lands where the thumb
                  already is (right after the last card) — no scroll-to-top round trip. */}
              {formData.exercises.length > 0 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('workouts.form.addExerciseLabel')}
                  onPress={() => setShowPicker(true)}
                  className={`h-11 flex-row items-center justify-center gap-1.5 rounded-2xl border border-dashed border-surface-border active:opacity-60 ${interactive('hover:border-brand-500/40 hover:bg-brand-500/5')}`}
                >
                  <Plus size={14} color={accent} />
                  <Text className="font-sans-semibold text-xs" style={{ color: accent }}>{t('common.addExercise')}</Text>
                </Pressable>
              )}
            </View>
          </View>

        </View>
      </ScrollView>

      {/* Sticky footer actions — Save stays reachable however long the form grows.
          -mx-5 lets the divider span edge-to-edge past Screen's px-5. */}
      <View className={`-mx-5 flex-row gap-3 border-t border-surface-border bg-surface-base px-5 pb-2 pt-3 ${wide ? 'justify-end' : ''}`}>
        <Button title={t('common.cancel')} variant="secondary" className={wide ? 'min-w-32' : 'flex-1'} onPress={goBack} />
        <Button title={t('common.saveChanges')} className={wide ? 'min-w-40' : 'flex-1'} onPress={handleSubmit} loading={save.busy} />
      </View>
      </KeyboardAvoid>

      {/* iOS-only Done bar docked above the numeric keypads (they have no return key). */}
      <KeyboardDoneAccessory nativeID={KEYPAD_DONE_ID} />

      {showPicker && (
        <ExercisePicker selectedIds={selectedIds} onSelect={addExercise} onClose={() => setShowPicker(false)} />
      )}
      <ReorderExercisesSheet
        open={showReorder}
        names={formData.exercises.map((e) => pickerExercises[e.exercise_id]?.name ?? t('workouts.form.exerciseFallback'))}
        rowKeys={rowKeys}
        groups={formData.exercises.map((e) => e.superset_group)}
        onMove={moveExercise}
        onClose={() => setShowReorder(false)}
      />
    </Screen>
  )
}
