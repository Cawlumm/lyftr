import { historyRow, holdExercises, rowOfWorkout, type HistoryRow, type Workout } from '@lyftr/shared'
import { client, lastTimesNow } from './lyftr'

// History's rows, from the server's summaries. A server from before them answers 400 or 404 (it
// reads "summaries" as a workout's id), and its whole workouts are summed up here instead.

const without = (err: unknown) => [400, 404].includes((err as { response?: { status?: number } })?.response?.status ?? 0)

const list = async (params: { offset?: number; limit: number; q?: string }): Promise<Workout[]> => {
  const rows = await client.workoutAPI.list(params)
  if (!Array.isArray(rows)) throw new Error('unreadable')
  return rows
}

export async function readHistory(offset: number, limit: number, q?: string): Promise<HistoryRow[]> {
  // The summaries have no search.
  if (q) return (await list({ offset, limit, q })).map(rowOfWorkout)
  try {
    const rows = await client.workoutAPI.summaries({ offset, limit })
    if (!Array.isArray(rows)) throw new Error('unreadable')
    const holds = holdExercises(lastTimesNow())
    return rows.map((r) => historyRow(r, holds))
  } catch (err) {
    if (!without(err)) throw err
    return (await list({ offset, limit })).map(rowOfWorkout)
  }
}

/** The workouts whose own day is in `from`..`to`. */
export async function readRange(from: string, to: string): Promise<HistoryRow[]> {
  try {
    const rows = await client.workoutAPI.summaries({ from, to, limit: 400 })
    if (!Array.isArray(rows)) throw new Error('unreadable')
    const holds = holdExercises(lastTimesNow())
    return rows.map((r) => historyRow(r, holds))
  } catch (err) {
    if (!without(err)) throw err
    // An older server has no range: the newest hundred, which is as far back as it shows here.
    return (await list({ limit: 100 })).map(rowOfWorkout).filter((r) => r.day >= from && r.day <= to)
  }
}
