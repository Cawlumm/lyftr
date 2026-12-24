// What a saved workout keeps of the program it was started from. The server does the same
// (backend/stores/workout.go createWorkoutTx), and cases/workoutLink.json holds both to it: change
// a rule there first.
import './marker'
import type { ProgramDoc } from './programDoc'

/**
 * The links to store for a new workout. A day that is unknown, a rest day or of another program is
 * left out, never refused: the save is what counts. A removed day keeps its link, for Undo.
 * `program` is the one the request names, or undefined when the person has none under that id.
 */
export function workoutLink(
  request: { program_id?: number | null; program_day_id?: number | null },
  program: ProgramDoc | undefined,
): { program_id?: number; program_day_id?: number } {
  const { program_id, program_day_id } = request
  if (program_id == null) return {}
  const named = program?.id === program_id ? program : undefined
  const day = named && [...named.days, ...named.removed_days].find((d) => d.id === program_day_id)
  return { program_id, ...(day && !day.is_rest_day && { program_day_id: day.id }) }
}
