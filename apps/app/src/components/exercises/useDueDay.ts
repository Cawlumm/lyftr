import { useCallback, useEffect, useState } from 'react'
import { dayLabel, nextStartableDay, uuidV4, type Program, type ProgramDay } from '@lyftr/shared'
import { client } from '../../lib/lyftr'

export interface Due { program: Program; day: ProgramDay }

/**
 * The program day that is up next, which "Add to Push A" adds to. `ready` once the server has
 * answered or failed to, so the button is not renamed under a finger.
 */
export function useDueDay(enabled: boolean, exerciseId: number) {
  const [due, setDue] = useState<Due | null>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    client.programAPI.list({ limit: 100 })
      .then((list) => { if (!cancelled) setDue(nextStartableDay(Array.isArray(list) ? list : [])) })
      .catch(() => {})
      .finally(() => { if (!cancelled) setReady(true) })
    return () => { cancelled = true }
  }, [enabled])
  const has = !!due?.day.exercises.some((e) => e.exercise_id === exerciseId)
  const name = due ? dayLabel(due.day, due.day.order_index) : ''

  // Adds the exercise to a day with one set and no target; answers how to take it out again.
  const add = useCallback(async ({ program, day }: Due): Promise<() => Promise<void>> => {
    const clientId = uuidV4()
    const change = await client.programAPI.addExercises(program.id, day.id!, {
      exercises: [{ client_id: clientId, exercise_id: exerciseId, sets: [{ target_reps: 0, target_weight: 0 }] }],
    })
    const after = change.days.find((d) => d.id === day.id)
    const row = after?.exercises.find((e) => e.client_id === clientId) ?? after?.exercises.filter((e) => e.exercise_id === exerciseId).pop()
    if (after) setDue((d) => (d && d.day.id === after.id ? { ...d, day: after } : d))
    return async () => {
      if (!row?.id) return
      const undone = await client.programAPI.removeExercise(program.id, day.id!, row.id)
      const back = undone.days.find((d) => d.id === day.id)
      if (back) setDue((d) => (d && d.day.id === back.id ? { ...d, day: back } : d))
    }
  }, [exerciseId])

  return { due: has ? null : due, name, ready: !enabled || ready, add }
}
