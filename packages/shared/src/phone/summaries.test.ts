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

it('matches Unicode letters regardless of case and treats % and _ literally', () => {
  const workouts: StoredWorkout[] = [
    { id: 1, name: 'Última sesión', duration: 0, started_at: '2026-01-01T00:00:00Z', created_at: '', exercises: [] },
    { id: 2, name: 'Жим лёжа', duration: 0, started_at: '2026-01-02T00:00:00Z', created_at: '', exercises: [] },
    { id: 3, name: '50% Day', duration: 0, started_at: '2026-01-03T00:00:00Z', created_at: '', exercises: [] },
    { id: 4, name: '500 Day', duration: 0, started_at: '2026-01-04T00:00:00Z', created_at: '', exercises: [] },
    { id: 5, name: 'Legs_1', duration: 0, started_at: '2026-01-05T00:00:00Z', created_at: '', exercises: [] },
    { id: 6, name: 'Legsx1', duration: 0, started_at: '2026-01-06T00:00:00Z', created_at: '', exercises: [] },
  ]
  const names = (q: string) => workoutSummaries(workouts, { q }).map((w) => w.name)

  expect(names('Última')).toEqual(['Última sesión'])
  expect(names('última')).toEqual(['Última sesión'])
  expect(names('ultima')).toEqual([])
  expect(names('Жим')).toEqual(['Жим лёжа'])
  expect(names('жим')).toEqual(['Жим лёжа'])
  expect(names('ЖИМ')).toEqual(['Жим лёжа'])
  expect(names('50%')).toEqual(['50% Day'])
  expect(names('legs_1')).toEqual(['Legs_1'])
})
