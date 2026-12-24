import { useLocalSearchParams } from 'expo-router'
import { FinishedWorkout } from '../../../src/components/workouts/finished/FinishedWorkout'

export default function WorkoutDetail() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <FinishedWorkout key={id} id={Number(id)} />
}
