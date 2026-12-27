import { router, type Href } from 'expo-router'

export const workoutHref = (id: number) => `/workouts/${id}`
export const openWorkout = (id: number) => router.push(workoutHref(id) as unknown as Href)
