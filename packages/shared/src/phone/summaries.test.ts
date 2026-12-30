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

// The search folds every alphabet and takes % and _ literally, as the server's does: a name
// with a capital outside English is found by its lowercase spelling, and a wildcard matches
// only itself.
it('search folds every alphabet and takes % and _ literally', () => {
  const workout = (id: number, name: string): StoredWorkout => ({
    id, name, duration: 0, started_at: '2026-01-01T00:00:00Z', created_at: '', exercises: [],
  })
  const all = [
    workout(1, 'Última sesión'), workout(2, 'Жим лёжа'), workout(3, '100% Day'),
    workout(4, '1000 Day'), workout(5, 'Day_1'), workout(6, 'DayX1'),
  ]
  const names = (q: string) => workoutSummaries(all, { q }).map((w) => w.name).sort()

  expect(names('última')).toEqual(['Última sesión'])
  expect(names('ЖИМ')).toEqual(['Жим лёжа'])
  expect(names('100%')).toEqual(['100% Day'])
  expect(names('%')).toEqual(['100% Day'])
  expect(names('Day_1')).toEqual(['Day_1'])
  expect(names('_')).toEqual(['Day_1'])
})
