import {
  activeSessionExercisesForDay, dayLabel, dayNumber, defaultWorkoutName, exerciseSteps, sessionNameForDay, sessionPlan, todaysDay,
  type Program, type ProgramDay, type SessionPlan,
} from '@lyftr/shared'
import { fit, sessionFor } from '../shop/fit'
import { currentProgram, useProgramChoice } from './currentProgram'
import { client, lastTimesNow, useWorkoutSession } from './lyftr'

// The one way a workout starts from a program day, whichever screen the tap was on. It only fills
// the session; where to go next is the caller's. One already running stays: the caller goes to it. It reads the store when called: a screen that only
// starts workouts and subscribed to it re-rendered, often hidden, on every set tick of a live one.
export function startProgramDay(program: Program, day: ProgramDay): void {
  if (useWorkoutSession.getState().session) return
  const exercises = sessionFor(day, activeSessionExercisesForDay(day), lastTimesNow())
  const covered = fit?.started(program.id, day)
  const { next_day_number, ...plan } = planOf(program, day)
  // The workouts of a changed week are not the plan's days, so they have none of its numbers.
  useWorkoutSession.getState().startSession(sessionNameForDay(program, day), exercises, program.id, day.id, covered || !next_day_number ? plan : { ...plan, next_day_number }, covered)
  if (exercises.some((ex) => exerciseSteps(ex.exercise).length === 0)) void fetchSteps(program.id)
}

// What comes after is the current program's day, also when this workout is from another one: Home and
// Train go by that.
function planOf(program: Program, day: ProgramDay): SessionPlan {
  const own = sessionPlan(program, day)
  const current = currentProgram()
  const due = current && todaysDay(current)
  if (!due || current.id === program.id || !useProgramChoice.getState().listed?.programs.some((p) => p.id === program.id)) return own
  return { day_name: own.day_name, next_day_name: dayLabel(due, due.order_index), next_day_number: dayNumber(current, due) }
}

/** A workout with nothing in it yet. As above, one already running stays. */
export function startEmptyWorkout(): void {
  const { session, startSession } = useWorkoutSession.getState()
  if (!session) startSession(defaultWorkoutName(), [])
}

// A program from a list has the how-to of its due day only, so any other day asks for the rest. The
// workout is already running and does without them until they come, or for good.
async function fetchSteps(programId: number): Promise<void> {
  try {
    const { days } = await client.programAPI.get(programId)
    const steps = new Map<number, string[]>()
    const ends = new Map<number, string>()
    for (const d of days ?? []) for (const ex of d.exercises ?? []) {
      steps.set(ex.exercise_id, ex.exercise?.instructions ?? [])
      if (ex.exercise?.image_url_end) ends.set(ex.exercise_id, ex.exercise.image_url_end)
    }
    useWorkoutSession.getState().fillInstructions(steps, ends)
  } catch {
    // Each exercise's own page asks again.
  }
}
