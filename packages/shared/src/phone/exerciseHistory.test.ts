import file from './cases/exerciseHistory.json'
import { runCases, type CaseFile } from './cases/runner'
import { exerciseProgress, exerciseSummary, exerciseWorkouts } from './exerciseHistory'
import type { Exercise, HistorySet, Workout } from '../types'

interface Series { count: number; from: string; every_hours: number; tz_offset_minutes?: number; sets: HistorySet[][] }
interface Query { op: string; today?: string; days?: number; offset?: number; limit?: number }
type Input = { exercise: Exercise; workouts?: Workout[]; series?: Series; queries: Query[] }

// As caseSeries in backend/stores/shared_history_cases_test.go.
const spread = ({ count, from, every_hours, tz_offset_minutes, sets }: Series, exercise: Exercise): Workout[] =>
  Array.from({ length: count }, (_, i) => ({
    id: i + 1, name: 'Day', duration: 0, created_at: '', tz_offset_minutes,
    started_at: new Date(Date.parse(from) + i * every_hours * 3_600_000).toISOString(),
    exercises: [{
      id: i + 1, exercise_id: exercise.id, exercise,
      sets: sets[i % sets.length].map((s, j) => ({ ...s, id: (i + 1) * 10 + j, set_number: j + 1 })),
    }],
  }))

runCases(file as unknown as CaseFile<Input, unknown>, ({ exercise, workouts, series, queries }) => {
  const all = series ? spread(series, exercise) : workouts!
  return queries.map((q) => {
    if (q.op === 'summary') return exerciseSummary(all, exercise, q.today!)
    if (q.op === 'workouts') return exerciseWorkouts(all, exercise, q.offset, q.limit)
    const progress = exerciseProgress(all, exercise, q.today!, q.days)
    return q.op === 'shape' ? { bucket: progress.bucket, points: progress.points.length } : progress
  })
})

// The page sizes are the handler's (GetExerciseWorkouts), too many rows for a case.
it('pages 20 unless asked and 50 at most', () => {
  const exercise = { id: 1, equipment: 'barbell' } as Exercise
  const all = spread({ count: 60, from: '2026-01-01T00:00:00Z', every_hours: 24, sets: [[{ weight: 100, reps: 5 }]] }, exercise)
  expect(exerciseWorkouts(all, exercise)).toHaveLength(20)
  expect(exerciseWorkouts(all, exercise, 0, 51)).toHaveLength(20)
  expect(exerciseWorkouts(all, exercise, 0, 50)).toHaveLength(50)
})
