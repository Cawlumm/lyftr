import file from './cases/workoutSummaries.json'
import { runCases, type CaseFile } from './cases/runner'
import { workoutSummaries, workoutSummary, type StoredWorkout, type SummaryFilter } from './summaries'

type Input = { workouts: StoredWorkout[]; queries: { filter?: SummaryFilter; id?: number }[] }

runCases(file as unknown as CaseFile<Input, unknown>, ({ workouts, queries }) =>
  queries.map((q) => (q.filter ? workoutSummaries(workouts, q.filter) : workoutSummary(workouts, q.id!))))

// The page sizes are the handler's (controllers/entrance.go), too many rows for a case.
it('gives 50 unless asked and 400 at most', () => {
  const many = Array.from({ length: 401 }, (_, i): StoredWorkout => ({
    id: i + 1, name: 'w', duration: 0, started_at: '2026-01-01T00:00:00Z', created_at: '', exercises: [],
  }))
  expect(workoutSummaries(many)).toHaveLength(50)
  expect(workoutSummaries(many, { limit: 0 })).toHaveLength(50)
  expect(workoutSummaries(many, { limit: 1000 })).toHaveLength(400)
})
