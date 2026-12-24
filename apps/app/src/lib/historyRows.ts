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

// The server's largest page of summaries, and an older server's of whole workouts.
const SUMMARIES = 400
const WHOLE = 100

/** Every workout whose own day is in `from`..`to`: one answer holds only the newest of a long range,
 *  so it is read until an answer comes short. */
export async function readRange(from: string, to: string): Promise<HistoryRow[]> {
  try {
    const all: HistoryRow[] = []
    const holds = holdExercises(lastTimesNow())
    for (;;) {
      const rows = await client.workoutAPI.summaries({ from, to, limit: SUMMARIES, offset: all.length })
      if (!Array.isArray(rows)) throw new Error('unreadable')
      all.push(...rows.map((r) => historyRow(r, holds)))
      if (rows.length < SUMMARIES) return all
    }
  } catch (err) {
    if (!without(err)) throw err
    // An older server has no range: its pages, newest first, until one reaches back past `from`.
    const all: HistoryRow[] = []
    for (let offset = 0; ; offset += WHOLE) {
      const rows = (await list({ offset, limit: WHOLE })).map(rowOfWorkout)
      all.push(...rows)
      if (rows.length < WHOLE || rows[rows.length - 1].day < from) return all.filter((r) => r.day >= from && r.day <= to)
    }
  }
}
