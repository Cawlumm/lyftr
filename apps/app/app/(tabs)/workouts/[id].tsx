import { useEffect, useState } from 'react'
import { Platform, Pressable, ScrollView, View } from 'react-native'
import { router, useLocalSearchParams, type Href } from 'expo-router'
import {
  ArrowLeft, ChevronRight, Clock, Edit2, Layers, Route, TimerOff, Trash2, TrendingUp,
} from '../../../src/components/ui/icons'
import { useAsyncAction, displayVolume, displayWeight, weightShort, type Workout, workoutDay, calcVolume, countWorkingSets, countsForWeightStats, exerciseDistance, exerciseVolume, formatDay, formatDistance, workoutDistance, uiMessage, useTranslation, type UiMessage } from '@lyftr/shared'
import { AppText, Button, ConfirmSheet, ErrorState, Loading, Screen, scrollBleed, deleteConfirmProps } from '../../../src/components/ui'
import { interactive, touchTarget } from '../../../src/components/ui/interaction'
import { linkProps } from '../../../src/components/ui/link'
import { ExerciseImage } from '../../../src/components/workouts/ExerciseImage'
import { ExerciseThumb } from '../../../src/components/workouts/superset'
import { client, useSettingsStore } from '../../../src/lib/lyftr'
import { useTheme } from '../../../src/theme/useTheme'
import { SetChip } from '../../../src/components/workouts/SetChip'
import { SupersetList, ReadOnlyRest, supersetPlace, useSupersetCardLabel } from '../../../src/components/workouts/SupersetReadOnly'
import { MuscleBadge } from '../../../src/components/workouts/MuscleBadge'
import { useSessionPillInset } from '../../../src/components/workouts/SessionPill'

// Exercise-detail leaf (workouts/exercise/[exerciseId]) — 1:1 port of web ExerciseDetail.
const exercisePath = (exerciseId: number) => `/workouts/exercise/${exerciseId}`


// Edit and Delete are 36px tall; only their height needs padding out (Edit is wider than 44).
const editHit = touchTarget(75, 36)

export default function WorkoutDetail() {
  const pillInset = useSessionPillInset()
  const { t } = useTranslation()
  const cardLabel = useSupersetCardLabel()
  const { id } = useLocalSearchParams<{ id: string }>()
  const settings = useSettingsStore((s) => s.settings)
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const wUnit = weightShort(settings.weight_unit)
  const restOn = settings.rest_enabled ?? true
  const { colors, accent } = useTheme()

  const [workout, setWorkout] = useState<Workout | null>(null)
  const [loading, setLoading] = useState(true)
  // A UiMessage, not its sentence, so the banner follows a live language switch.
  const [error, setError] = useState<UiMessage | null>(null)
  // Bumping this re-runs the load effect — three lines, rather than restructuring a
  // working effect to gain a retry button.
  const [retryKey, setRetryKey] = useState(0)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    fetchSettings()
  }, [fetchSettings])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const data = await client.workoutAPI.get(Number(id))
        if (!cancelled) setWorkout(data)
      } catch (err) {
        if (!cancelled) setError({ key: 'errors.unknown', cause: err })
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [id, retryKey])

  // Deep links can land here with no history — fall back to the list route.
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/workouts'))

  // Web's portal bottom-sheet confirm, ported 1:1 to a slide-up ConfirmSheet
  // (replaces the interim OS Alert) — closer to the web app the user knows.
  // The catch here just closed up and left the screen unchanged, which is
  // indistinguishable from a tap that never registered. It says why now.
  const remove = useAsyncAction(async () => {
    if (!workout) return
    await client.workoutAPI.delete(workout.id)
    goBack() // list refetches on focus
  }, t('workouts.deleteFailed'))

  if (loading) return <Loading />


  if (error || !workout) {
    return (
      <Screen maxWidth="medium">
        <View className="flex-1 py-4">
          <ErrorState
            size="page"
            title={t('workouts.detail.loadFailed')}
            message={error ? uiMessage(error) : t('workouts.detail.gone')}
            onRetry={error ? () => { setError(null); setRetryKey((k) => k + 1) } : undefined}
            secondary={<Button title={t('workouts.detail.backToWorkouts')} variant="secondary" onPress={goBack} />}
          />
        </View>
      </Screen>
    )
  }

  const exs = workout.exercises ?? []
  const totalVolume = displayVolume(calcVolume(workout), wUnit)
  const totalSets = countWorkingSets(workout)
  const distanceM = workoutDistance(workout)
  const durationMin = Math.round(workout.duration / 60)
  const backHit = touchTarget(92, 19)
  const deleteHit = touchTarget(36, 36, { disabled: remove.busy })

  return (
    <Screen maxWidth="medium">
      <ScrollView style={scrollBleed} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 + pillInset }}>
        <View className="gap-5 py-4">
          {/* Back nav + actions (web's top row) */}
          <View className="flex-row items-center justify-between">
            <Pressable
              onPress={goBack}
              accessibilityRole={Platform.OS === 'web' ? 'button' : undefined}
              style={backHit.style}
              className={`active:opacity-60 ${backHit.outer}`}
            >
              <View className={`flex-row items-center gap-1.5 rounded-md group-hover/hit:opacity-80 ${backHit.inner}`}>
                <ArrowLeft size={16} color={colors.txMuted} />
                <AppText variant="body" color="muted">{t('workouts.detail.back')}</AppText>
              </View>
            </Pressable>
            <View className="flex-row items-center gap-2">
              {/* Clear hierarchy over two competing colored squares: Edit is the
                  primary action, so it gets a labeled brand pill; Delete stays a
                  quiet ghost glyph and only turns red at the confirm step (ConfirmSheet).
                  Both are h-9 so they read as a matched pair. */}
              <Pressable
                {...linkProps(`/workouts/${workout.id}/edit`, () => router.push(`/workouts/${workout.id}/edit`))}
                accessibilityLabel={t('workouts.detail.editLabel')}
                style={editHit.style}
                className={`active:scale-95 ${editHit.outer}`}
              >
                <View className={`h-9 flex-row items-center gap-1.5 rounded-lg border border-brand-500/20 bg-brand-500/10 px-3 group-hover/hit:bg-brand-500/20 ${editHit.inner}`}>
                  <Edit2 size={15} color={accent} strokeWidth={2.2} />
                  <AppText variant="label" style={{ color: accent }}>{t('common.edit')}</AppText>
                </View>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('workouts.detail.deleteLabel')}
                onPress={() => setConfirming(true)}
                disabled={remove.busy}
                style={deleteHit.style}
                className={`${remove.busy ? 'opacity-40' : ''} ${deleteHit.outer}`}
              >
                <View className={`h-9 w-9 items-center justify-center rounded-lg group-active/hit:bg-error-500/10 ${remove.busy ? '' : 'group-hover/hit:bg-error-500/10'} ${deleteHit.inner}`}>
                  <Trash2 size={17} color={colors.txMuted} strokeWidth={2.2} />
                </View>
              </Pressable>
            </View>
          </View>

          {/* Delete confirm — slide-up bottom sheet (mirrors web's portal sheet). */}
          <ConfirmSheet
            {...deleteConfirmProps({ title: t('workouts.deleteConfirmTitle'), name: workout.name })}
            open={confirming}
            busy={remove.busy}
            error={remove.error}
            onConfirm={() => { void remove.run() }}
            onCancel={() => { setConfirming(false); remove.reset() }}
          />

          {/* Header card */}
          <View className="bg-surface-raised border border-surface-border rounded-2xl p-4">
            <View className="flex-row items-start gap-3">
              <ExerciseImage url={exs[0]?.exercise?.image_url} photo={exs[0] ? { exerciseId: exs[0].exercise_id, photoId: exs[0].exercise?.photo_id } : undefined} size="hero" />
              <View className="flex-1">
                <AppText variant="heading" headingLevel={1}>{workout.name}</AppText>
                <AppText variant="body" color="muted" className="mt-0.5">
                  {formatDay(workoutDay(workout), 'weekdayDate')}
                </AppText>
              </View>
            </View>

            {/* Stats strip: Duration / Sets / Volume */}
            <View className="flex-row mt-4 pt-4 border-t border-surface-border">
              <View className="flex-1 items-center">
                <View className="flex-row items-center gap-1 mb-0.5">
                  <Clock size={13} color={colors.txMuted} />
                  <AppText variant="caption" color="muted">{t('workouts.detail.duration')}</AppText>
                </View>
                <AppText variant="heading" style={{ fontVariant: ['tabular-nums'] }}>
                  {durationMin}
                  <AppText variant="caption" color="muted"> {t('workouts.detail.minutesUnit')}</AppText>
                </AppText>
              </View>
              <View className="flex-1 items-center border-l border-surface-border">
                <View className="flex-row items-center gap-1 mb-0.5">
                  <Layers size={13} color={colors.txMuted} />
                  <AppText variant="caption" color="muted">{t('workouts.detail.sets')}</AppText>
                </View>
                <AppText variant="heading" style={{ fontVariant: ['tabular-nums'] }}>{totalSets}</AppText>
              </View>
              {(totalVolume > 0 || distanceM === 0) && (
                <View className="flex-1 items-center border-l border-surface-border">
                  <View className="flex-row items-center gap-1 mb-0.5">
                    <TrendingUp size={13} color={colors.txMuted} />
                    <AppText variant="caption" color="muted">{t('workouts.detail.volume')}</AppText>
                  </View>
                  <AppText variant="heading" style={{ fontVariant: ['tabular-nums'] }}>
                    {totalVolume > 0 ? totalVolume.toLocaleString() : '—'}
                    {totalVolume > 0 && <AppText variant="caption" color="muted"> {wUnit}</AppText>}
                  </AppText>
                </View>
              )}
              {distanceM > 0 && (
                <View className="flex-1 items-center border-l border-surface-border">
                  <View className="flex-row items-center gap-1 mb-0.5">
                    <Route size={13} color={colors.txMuted} />
                    <AppText variant="caption" color="muted">{t('workouts.detail.distance')}</AppText>
                  </View>
                  <AppText variant="heading" style={{ fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit>
                    {formatDistance(distanceM, wUnit)}
                  </AppText>
                </View>
              )}
            </View>

            {workout.notes ? (
              <View className="mt-3 pt-3 border-t border-surface-border">
                <AppText variant="body" color="muted">{workout.notes}</AppText>
              </View>
            ) : null}
          </View>

          {/* Exercises */}
          {!restOn && (
            <View className="flex-row items-center gap-1.5 px-1">
              <TimerOff size={13} color={colors.txMuted} />
              <AppText variant="caption" color="muted">{t('common.rest.timerOff')}</AppText>
            </View>
          )}
          <View className="gap-3">
            <SupersetList rows={exs} restOn={restOn} renderMember={(ex, slot) => {
              const exIdx = slot.index
              const place = supersetPlace(exs, exIdx)
              const sets = ex.sets ?? []
              const weighted = sets.filter(countsForWeightStats)
              const maxWeightLbs = weighted.length > 0 ? Math.max(...weighted.map((s) => s.weight || 0)) : 0
              const maxWeight = displayWeight(maxWeightLbs, wUnit)
              const exVol = displayVolume(exerciseVolume(sets), wUnit)
              const exDistance = exerciseDistance(sets)
              const setsSummary = [
                t('common.count.sets', { count: countWorkingSets({ exercises: [ex] }) }),
                ...(exVol > 0 ? [`${exVol.toLocaleString()} ${wUnit}`] : []),
                ...(exDistance > 0 ? [formatDistance(exDistance, wUnit)] : []),
              ].join(' · ')

              return (
                <Pressable
                  key={ex.id ?? ex.exercise_id}
                  {...linkProps(exercisePath(ex.exercise_id), () => router.push(exercisePath(ex.exercise_id) as Href))}
                  // On web the card is a link, named by what it opens rather than its text run together.
                  accessibilityLabel={Platform.OS === 'web' ? cardLabel(place, ex.exercise?.name) : undefined}
                  // Card surface inlined (not <Card>): its baked-in p-4 can't be
                  // overridden safely (two padding classes = stylesheet-order
                  // roulette) and this card needs edge-to-edge inner sections.
                  className={`relative overflow-hidden active:scale-[0.99] ${slot.grouped ? '' : `bg-surface-raised border border-surface-border rounded-2xl ${interactive('hover:border-brand-500/40')}`}`}
                >
                  <View className="flex-row items-center gap-3 p-4">
                    {slot.grouped ? <ExerciseThumb url={ex.exercise?.image_url} photo={{ exerciseId: ex.exercise_id, photoId: ex.exercise?.photo_id }} tag={slot.tag} colorIndex={slot.colorIndex} /> : <ExerciseImage url={ex.exercise?.image_url} photo={{ exerciseId: ex.exercise_id, photoId: ex.exercise?.photo_id }} />}
                    <View className="flex-1">
                      <AppText variant="subheading" numberOfLines={1}>{ex.exercise?.name}</AppText>
                      <View className="flex-row items-center gap-2 mt-0.5">
                        {ex.exercise?.muscle_group ? <MuscleBadge muscle={ex.exercise.muscle_group} /> : null}
                        <AppText variant="caption" color="muted" numberOfLines={1} className="flex-shrink">
                          {setsSummary}
                        </AppText>
                      </View>
                    </View>
                    {maxWeight > 0 && (
                      <View className="items-end mr-1">
                        <AppText variant="label" color="muted">{t('workouts.detail.best')}</AppText>
                        <AppText variant="subheading" color="brand" style={{ fontVariant: ['tabular-nums'] }}>
                          {maxWeight} {wUnit}
                        </AppText>
                      </View>
                    )}
                    <ChevronRight size={16} color={colors.txMuted} />
                  </View>

                  {sets.length > 0 && (
                    <View className="flex-row items-center gap-2 px-4 pb-4 pt-3 border-t border-surface-border/50">
                      <View className="flex-1 flex-row flex-wrap gap-1.5">
                        {sets.map((set, i) => (
                          <SetChip key={i} set={set} isBest={countsForWeightStats(set) && set.weight === maxWeightLbs && maxWeightLbs > 0} unit={wUnit} />
                        ))}
                      </View>
                      {restOn && !slot.grouped && <ReadOnlyRest place={null} restSeconds={ex.rest_seconds} />}
                    </View>
                  )}
                </Pressable>
              )
            }} />
          </View>
        </View>
      </ScrollView>
    </Screen>
  )
}
