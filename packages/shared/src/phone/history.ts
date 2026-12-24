// What the phone reads out of all its workouts: bests, "last time" and one exercise's page. The
// rules are in their own files.
import './marker'
import type { Backend } from '../backend'
import { instantToDay } from '../utils/dateUtils'
import { bestsOn } from './bests'
import type { PhoneContext } from './context'
import { loggedWorkouts, type PhoneWorkout } from './documents'
import { refusal } from './errors'
import { exerciseBook } from './exercises'
import { exerciseProgress, exerciseSummary, exerciseWorkouts } from './exerciseHistory'
import { lastTimes } from './lastTimes'
import { isDay } from './limits'
import { PHONE_USER_ID } from './settings'
import type { Reader } from './store'

type ExerciseReads = Pick<Backend['exerciseAPI'], 'lastSets' | 'getSummary' | 'getProgress' | 'getWorkouts'>

export function historyApi(ctx: PhoneContext): { statsAPI: Pick<Backend['statsAPI'], 'bests'>; exerciseAPI: ExerciseReads } {
  const today = () => instantToDay(ctx.now().toISOString())

  // An id that names nothing is no error: its history is empty.
  const ofExercise = <T>(id: number, rule: (workouts: PhoneWorkout[], exercise: { id: number; equipment: string }) => T) =>
    ctx.read(async (tx: Reader) => {
      const book = await exerciseBook(ctx, tx)
      return rule(await loggedWorkouts(ctx, tx, book), { id, equipment: book.byNumber(id).equipment })
    })

  return {
    statsAPI: {
      bests: async (date) => {
        if (date && !isDay(date)) throw refusal('INVALID_DATE')
        return ctx.read(async (tx) => bestsOn(await loggedWorkouts(ctx, tx), date || today(), PHONE_USER_ID))
      },
    },
    exerciseAPI: {
      lastSets: () => ctx.read(async (tx) => lastTimes(await loggedWorkouts(ctx, tx), PHONE_USER_ID)),
      getSummary: (id) => ofExercise(id, (all, exercise) => exerciseSummary(all, exercise, today())),
      getProgress: (id, days) => ofExercise(id, (all, exercise) => exerciseProgress(all, exercise, today(), days)),
      getWorkouts: (id, offset, limit) => ofExercise(id, (all, exercise) => exerciseWorkouts(all, exercise, offset, limit)),
    },
  }
}
