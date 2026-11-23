import { router, type Href } from 'expo-router'
import { defaultWorkoutName, useTranslation, type Exercise } from '@lyftr/shared'
import { Button, Card, EmptyState } from '../../ui'
import { TrendingUp } from '../../ui/icons'
import { useWorkoutSession } from '../../../lib/lyftr'
import { newSessionExercise } from '../../../lib/sessionExercise'

// What the button does depends on the workout in progress: none, so start one with this exercise;
// one without it, so add it; one that already has it, so go there.
export function useStartWithExercise(exercise: Exercise) {
  const session = useWorkoutSession((s) => s.session)
  const startSession = useWorkoutSession((s) => s.startSession)
  const addExercise = useWorkoutSession((s) => s.addExercise)
  const has = !!session?.exercises.some((e) => e.exercise_id === exercise.id)
  const labelKey = !session ? 'exercises.history.empty.start' : has ? 'exercises.history.empty.go' : 'exercises.history.empty.add'
  const run = () => {
    if (!session) startSession(defaultWorkoutName(), [newSessionExercise(exercise)])
    else if (!has) addExercise(newSessionExercise(exercise))
    router.push('/workouts/active' as unknown as Href)
  }
  return { labelKey, run } as const
}

// Never done: say what appears here, and offer the one thing that makes it appear.
export function HistoryEmpty({ exercise }: { exercise: Exercise }) {
  const { t } = useTranslation()
  const start = useStartWithExercise(exercise)
  return (
    <Card className="rounded-2xl">
      <EmptyState
        compact
        icon={TrendingUp}
        title={t('exercises.history.empty.title')}
        subtitle={t('exercises.history.empty.body')}
        action={<Button title={t(start.labelKey)} onPress={start.run} />}
      />
    </Card>
  )
}
