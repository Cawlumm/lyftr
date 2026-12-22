import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import { uiMessage, useTranslation, weightShort, type Workout } from '@lyftr/shared'
import { client } from '../../lib/lyftr'
import { AppText, Button, ErrorState, linkProps, Skeleton } from '../ui'
import { WorkoutCard } from '../workouts/WorkoutCard'
import { useDisplayUnit } from '../../lib/useUnitKnown'

// The last workout, under the plan: what was done last is what says what to do next. It was on Home.
export function LastWorkout() {
  const { t } = useTranslation()
  const unit = weightShort(useDisplayUnit())
  const [state, setState] = useState<{ workout?: Workout; failed?: unknown } | null>(null)
  const load = useCallback(() => {
    client.workoutAPI.list({ limit: 1 }).then(
      (rows) => setState({ workout: rows?.[0] }),
      // A later read that fails keeps what is on screen.
      (failed) => setState((s) => s ?? { failed }),
    )
  }, [])
  useEffect(load, [load])
  const focused = useRef(false)
  useFocusEffect(useCallback(() => {
    if (!focused.current) { focused.current = true; return }
    load()
  }, [load]))

  if (state && !state.workout && !state.failed) return null
  return (
    <View className="mt-6 gap-2">
      <View className="flex-row items-center justify-between gap-3">
        <AppText variant="heading">{t('home.lastWorkout.title')}</AppText>
        <Button size="sm" variant="ghost" flushEnd title={t('nav.part.history')} link={linkProps('/workouts', () => router.navigate('/workouts'))} />
      </View>
      {state === null ? <Skeleton height={96} radius={20} />
        : state.failed ? <ErrorState title={t('workouts.list.loadFailed')} message={uiMessage({ key: 'errors.unknown', cause: state.failed })} onRetry={load} />
          : <WorkoutCard workout={state.workout!} unit={unit} onPress={() => router.navigate(`/workouts/${state.workout!.id}`)} onDeleted={load} />}
    </View>
  )
}
