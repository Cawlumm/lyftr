import { activeSessionExercisesForDay, sessionNameForDay, sessionPlan, type Program, type ProgramDay } from '@lyftr/shared'
import { useWorkoutSession } from './lyftr'

// The one way a workout starts from a program day, whichever screen the tap was on. It only fills
// the session; where to go next is the caller's. It reads the store when called: a screen that only
// starts workouts and subscribed to it re-rendered, often hidden, on every set tick of a live one.
export function startProgramDay(program: Program, day: ProgramDay): void {
  useWorkoutSession.getState().startSession(sessionNameForDay(program, day), activeSessionExercisesForDay(day), program.id, day.id, sessionPlan(program, day))
}
