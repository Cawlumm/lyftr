// The one door to "Change this week". It is a part of Pro and in every build; who sees it is asked
// where it is drawn (useProShown): in a browser, somebody on a server of their own.
import type { ActiveSessionExercise, LastTimes, ProgramDay } from '@lyftr/shared'

// eslint-disable-next-line @typescript-eslint/no-require-imports
export const fit: typeof import('../components/fit') | null = require('../components/fit') as typeof import('../components/fit')

/** The programs as this week reads them, for every screen a workout starts from. */
export const useWeekPrograms: typeof import('../components/fit').useWeekPrograms = fit!.useWeekPrograms

/** Days a week as this week counts them. */
export const useWeekDays: typeof import('../components/fit').useWeekDays = fit!.useWeekDays

/** What a workout from a day of a program is filled in with. */
export const sessionFor: (day: ProgramDay, exercises: ActiveSessionExercise[], last: LastTimes) => ActiveSessionExercise[] = fit!.sessionFor
