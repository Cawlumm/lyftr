import { useLocalSearchParams } from 'expo-router'
import { parseFilters } from '@lyftr/shared'
import { ExerciseBrowser } from '../../../src/components/workouts/ExerciseBrowser'
import { browseGroups } from '../../../src/components/exercises/words'
import { TrainHeader } from '../../../src/components/shell/TabHeader'

// Read-only exercise catalogue, the Exercises part of Train. Lives in the workouts stack so
// a row opens workouts/exercise/[exerciseId] and back returns here.
//
// The old /exercises?q=&muscle=&equipment= links arrive here through a redirect, so the query
// seeds the filters. In-app navigation passes none, which parses to the empty filters.
export default function WorkoutsExercises() {
  const params = useLocalSearchParams<{ q?: string; muscle?: string; equipment?: string; show?: string }>()
  const first = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v)
  return (
    <ExerciseBrowser
      header={(add) => <TrainHeader part="exercises" action={add} />}
      initialQuery={first(params.q)?.trim() ?? ''}
      initialFilters={parseFilters(browseGroups({ includeMine: true }), (key) => first(params[key as keyof typeof params]) ?? null)}
    />
  )
}
