import { Redirect, useLocalSearchParams, type Href } from 'expo-router'

// A finished workout is changed where it is read; this address is from before that.
export default function EditWorkout() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <Redirect href={`/workouts/${id}` as Href} />
}
