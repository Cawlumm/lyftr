// "Change this week", a part of Pro. Reached through ../../shop/fit only.
import { useSettingsStore } from '../../lib/lyftr'
import { fillFromLast, todayStr, type ActiveSessionExercise, type LastTimes, type ProgramDay } from '@lyftr/shared'
import { changedSession, type ShownDay } from '@lyftr/shared/src/pro/week'
import { noteStarted } from './store'

export { FitScreen } from './FitScreen'
export { useBegun } from './shown'
export { useHomeWeek, useWeekDays, useWeekPrograms } from './HomeWeek'
export { useProgramWeek, type ProgramWeek } from './ProgramWeek'

/** A workout's exercises filled in from last time; one from a changed day may hold less than that. */
export function sessionFor(day: ProgramDay, exercises: ActiveSessionExercise[], last: LastTimes): ActiveSessionExercise[] {
  return 'covers' in day ? changedSession(day as ShownDay, exercises, last, useSettingsStore.getState().settings) : fillFromLast(exercises, last)
}

/** Called as a workout starts: a changed day's workout stands for every day it covers, which are given
 *  back to be logged with it. */
export function started(programId: number, day: ProgramDay): number[] | undefined {
  if (!('covers' in day) || day.id == null) return undefined
  const covers = (day as ShownDay).covers.map(Number).filter(Number.isFinite)
  noteStarted(programId, { id: day.id, day: todayStr(), covers })
  return covers
}
