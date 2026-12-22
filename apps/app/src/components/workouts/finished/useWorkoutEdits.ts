import { useEffect, useState } from 'react'
import {
  applyWorkoutChange, editableWorkout, sendWorkoutChange, splitWorkoutChange, undoOfWorkoutChange,
  type EditableWorkout, type WorkoutChange, type WorkoutField, type WorkoutSummary,
} from '@lyftr/shared'
import { client, useServerInfo } from '../../../lib/lyftr'
import { useQueuedEdits } from '../../../hooks/useQueuedEdits'

/** A finished workout, read once and changed one part at a time. */
export function useWorkoutEdits(id: number) {
  const info = useServerInfo()
  const edits = useQueuedEdits<EditableWorkout, WorkoutChange, WorkoutField>('workout', id, {
    read: async () => editableWorkout(await client.workoutAPI.get(id)),
    split: splitWorkoutChange,
    apply: applyWorkoutChange,
    send: (now, change, parts) => sendWorkoutChange(client.workoutAPI, now, change, parts),
    undoOf: undoOfWorkoutChange,
    parts: info ? !!info.workout_edits : undefined,
  })
  const [summary, setSummary] = useState<WorkoutSummary | null>(null)

  // Which sets were bests is the server's to say, and an edit can change it.
  const summaries = !!info?.workout_summaries
  const sent = edits.state && !edits.state.pending ? edits.state.confirmed : null
  useEffect(() => {
    if (!summaries || !sent) return
    let gone = false
    // Without it the page stands with no plate marked.
    client.workoutAPI.summary(id).then((s) => { if (!gone) setSummary(s) }, () => {})
    return () => { gone = true }
  }, [summaries, sent, id])

  return { ...edits, workout: edits.doc, bests: summary?.bests ?? [] }
}
