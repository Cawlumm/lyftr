import type { Workout } from '../types'
import { historyRow, historyWeeks, holdExercises, monthBefore, monthCells, rowOfWorkout } from './history'

const set = (reps: number, weight = 0, duration = 0, distance = 0, is_warmup = false) => ({ set_number: 1, reps, weight, duration, distance, is_warmup })

it('draws a whole workout on its own day, warm-ups as nothing, holds and runs apart', () => {
  const row = rowOfWorkout({
    id: 7, name: 'Push A', duration: 3000, started_at: '2026-12-22T02:00:00Z', tz_offset_minutes: -300,
    exercises: [
      { exercise_id: 1, exercise: { equipment: 'barbell' }, sets: [set(10, 45, 0, 0, true), set(8, 100), set(8, 100)] },
      { exercise_id: 2, exercise: { tracking_type: 'time' }, sets: [set(0, 0, 60), set(0, 0, 45)] },
      { exercise_id: 3, exercise: { tracking_type: 'distance_time' }, sets: [set(0, 0, 855, 2414)] },
    ],
  } as unknown as Workout)
  expect(row.day).toBe('2026-12-21')
  expect(row.exercises).toEqual([{ exercise_id: 1, sets: 2 }])
  expect(row.holds).toEqual([{ exercise_id: 2, sets: 2 }])
  expect([row.cardio_seconds, row.cardio_meters, row.volume_lbs]).toEqual([855, 2414, 1600])
})

it('takes the holds out of a summary, known by last time', () => {
  const holds = holdExercises({ 2: { exercise_id: 2, started_at: '', sets: [set(0, 0, 60)] }, 1: { exercise_id: 1, started_at: '', sets: [set(8, 100)] } })
  const row = historyRow({ id: 1, name: 'x', day: '2026-12-22', duration: 1, exercises: [{ exercise_id: 1, sets: 3 }, { exercise_id: 2, sets: 2 }], volume_lbs: 0, bests: [] }, holds)
  expect(row.exercises).toEqual([{ exercise_id: 1, sets: 3 }])
  expect(row.holds).toEqual([{ exercise_id: 2, sets: 2 }])
})

it('groups by the week of each row\'s own day, Monday first', () => {
  const weeks = historyWeeks([{ day: '2026-12-22' }, { day: '2026-12-21' }, { day: '2026-12-20' }])
  expect(weeks.map((w) => [w.monday, w.rows.length])).toEqual([['2026-12-21', 2], ['2026-12-14', 1]])
})

it('lays a month out from Monday', () => {
  // December 2026 starts on a Tuesday.
  const cells = monthCells('2026-12')
  expect(cells.slice(0, 2)).toEqual([null, '2026-12-01'])
  expect(cells).toHaveLength(32)
  expect(monthBefore('2027-01')).toBe('2026-12')
})

it('counts a finished set by what it holds, whatever the exercise asks for now', () => {
  const set = (more: object) => ({ set_number: 1, reps: 0, weight: 0, duration: 0, distance: 0, ...more })
  const row = rowOfWorkout({
    id: 1, name: 'W', started_at: '2026-04-25T10:00:00Z', tz_offset_minutes: 0, duration: 0,
    exercises: [
      { exercise_id: 1, exercise: { tracking_type: 'time' }, sets: [set({ reps: 5, weight: 100 })] },
      { exercise_id: 2, exercise: { tracking_type: 'weight_reps' }, sets: [set({ duration: 60 })] },
      { exercise_id: 3, exercise: { tracking_type: 'reps' }, sets: [set({ distance: 400, duration: 90 })] },
    ],
  } as never)
  expect(row.exercises).toEqual([{ exercise_id: 1, sets: 1 }])
  expect(row.holds).toEqual([{ exercise_id: 2, sets: 1 }])
  expect(row.cardio_meters).toBe(400)
})
