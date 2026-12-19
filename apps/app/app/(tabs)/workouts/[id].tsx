import { useEffect, useState } from 'react'
import { Platform, Pressable, ScrollView, View } from 'react-native'
import { router, useLocalSearchParams, type Href } from 'expo-router'
import {
  ChevronRight, Clock, Layers, Pencil, Route, TimerOff, Trash2, TrendingUp,
} from '../../../src/components/ui/icons'
import { useAsyncAction, displayVolume, displayWeight, weightShort, defaultDistanceUnit, type Workout, workoutDay, calcVolume, countWorkingSets, countsForWeightStats, exerciseDistance, exerciseVolume, formatDay, formatDistance, formatNumber, workoutDistance, uiMessage, useTranslation, type UiMessage } from '@lyftr/shared'
import { AppText, Button, ConfirmSheet, ErrorState, IconButton, Loading, PageHeader, Screen, scrollBleed, deleteConfirmProps } from '../../../src/components/ui'
import { PRESS, interactive } from '../../../src/components/ui/interaction'
import { linkProps } from '../../../src/components/ui/link'
import { ExerciseImage } from '../../../src/components/workouts/ExerciseImage'
import { ExerciseThumb } from '../../../src/components/workouts/superset'
import { client, useSettingsStore } from '../../../src/lib/lyftr'
import { useBreakpoint } from '../../../src/lib/useBreakpoint'
import { useTheme } from '../../../src/theme/useTheme'
import { SetChip } from '../../../src/components/workouts/SetChip'
import { SupersetList, ReadOnlyRest, supersetPlace, useSupersetCardLabel } from '../../../src/components/workouts/SupersetReadOnly'
import { MuscleBadge } from '../../../src/components/workouts/MuscleBadge'
import { useSessionPillInset } from '../../../src/components/workouts/SessionPill'

// Exercise-detail leaf (workouts/exercise/[exerciseId]) — 1:1 port of web ExerciseDetail.
const exercisePath = (exerciseId: number) => `/workouts/exercise/${exerciseId}`


export default function WorkoutDetail() {
  const pillInset = useSessionPillInset()
  const bp = useBreakpoint()
  const { t } = useTranslation()
  const cardLabel = useSupersetCardLabel()
  const { id } = useLocalSearchParams<{ id: string }>()
  const settings = useSettingsStore((s) => s.settings)
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const wUnit = weightShort(settings.weight_unit)
  const dUnit = settings.distance_unit ?? defaultDistanceUnit(settings.weight_unit)
  const restOn = settings.rest_enabled ?? true
  const { colors } = useTheme()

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
  const stats: { key: string; Icon: typeof Clock; label: string; value: string; unit?: string }[] = [
    { key: 'duration', Icon: Clock, label: t('workouts.detail.duration'), value: formatNumber(durationMin, { decimals: 0, grouped: true }), unit: t('workouts.detail.minutesUnit') },
    { key: 'sets', Icon: Layers, label: t('workouts.detail.sets'), value: formatNumber(totalSets, { decimals: 0, grouped: true }) },
    ...(totalVolume > 0 || distanceM === 0
      ? [{ key: 'volume', Icon: TrendingUp, label: t('workouts.detail.volume'), value: totalVolume > 0 ? formatNumber(totalVolume, { decimals: 0, grouped: true }) : '—', unit: totalVolume > 0 ? wUnit : undefined }]
      : []),
    ...(distanceM > 0
      ? [{ key: 'distance', Icon: Route, label: t('workouts.detail.distance'), value: formatDistance(distanceM, dUnit) }]
      : []),
  ]
  const perRow = !bp.sm && stats.length === 4 ? 2 : stats.length
  const statRows = Array.from({ length: Math.ceil(stats.length / perRow) }, (_, r) => stats.slice(r * perRow, (r + 1) * perRow))

  return (
    <Screen maxWidth="medium">
      <ScrollView style={scrollBleed} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 + pillInset }}>
        <View className="gap-5 py-4">
          <PageHeader
            back={{ onPress: goBack, label: t('common.back') }}
            action={
              <View className="flex-row items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  icon={Pencil}
                  title={t('common.edit')}
                  accessibilityLabel={t('workouts.detail.editLabel')}
                  link={linkProps(`/workouts/${workout.id}/edit`, () => router.push(`/workouts/${workout.id}/edit`))}
                />
                <IconButton
                  icon={Trash2}
                  label={t('workouts.detail.deleteLabel')}
                  variant="danger"
                  onPress={() => setConfirming(true)}
                  disabled={remove.busy}
                />
              </View>
            }
          />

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

            {/* Stats strip: Duration / Sets / Volume / Distance. Four across do not fit a phone,
                so below the sm breakpoint they sit two by two. */}
            <View className="mt-4 border-t border-surface-border">
              {statRows.map((row, r) => (
                <View key={r} testID={`workout-stats-row-${r}`} className={`flex-row ${r > 0 ? 'border-t border-surface-border' : ''} pt-4 ${r < statRows.length - 1 ? 'pb-4' : ''}`}>
                  {row.map((stat, i) => (
                    <View key={stat.key} className={`min-w-0 flex-1 items-center px-1 ${i > 0 ? 'border-l border-surface-border' : ''}`}>
                      <View className="mb-0.5 flex-row flex-wrap items-center justify-center gap-1">
                        <stat.Icon size={13} color={colors.txMuted} />
                        <AppText variant="caption" color="muted" style={{ textAlign: 'center' }}>{stat.label}</AppText>
                      </View>
                      <AppText variant="heading" style={{ fontVariant: ['tabular-nums'], textAlign: 'center' }}>
                        {stat.value}
                        {stat.unit ? <AppText variant="caption" color="muted"> {stat.unit}</AppText> : null}
                      </AppText>
                    </View>
                  ))}
                </View>
              ))}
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
                ...(exVol > 0 ? [`${formatNumber(exVol, { decimals: 0, grouped: true })} ${wUnit}`] : []),
                ...(exDistance > 0 ? [formatDistance(exDistance, dUnit)] : []),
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
                  className={`relative overflow-hidden ${PRESS.card} ${slot.grouped ? '' : `bg-surface-raised border border-surface-border rounded-2xl ${interactive('hover:border-brand-500/40')}`}`}
                >
                  <View className="flex-row items-center gap-3 p-4">
                    {slot.grouped ? <ExerciseThumb url={ex.exercise?.image_url} photo={{ exerciseId: ex.exercise_id, photoId: ex.exercise?.photo_id }} tag={slot.tag} colorIndex={slot.colorIndex} /> : <ExerciseImage url={ex.exercise?.image_url} photo={{ exerciseId: ex.exercise_id, photoId: ex.exercise?.photo_id }} />}
                    <View className="flex-1">
                      <AppText variant="subheading" numberOfLines={1}>{ex.exercise?.name}</AppText>
                      <View className="flex-row flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                        {ex.exercise?.muscle_group ? <MuscleBadge muscle={ex.exercise.muscle_group} /> : null}
                        <AppText variant="caption" color="muted" className="flex-shrink">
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
                          <SetChip key={i} set={set} isBest={countsForWeightStats(set) && set.weight === maxWeightLbs && maxWeightLbs > 0} unit={wUnit} distanceUnit={dUnit} />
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
