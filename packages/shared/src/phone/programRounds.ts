// The rounds of a program, newest first (GET /programs/:id/rounds). The server answers the same
// (backend/stores/program_rounds.go), and cases/programRounds.json holds both to it: change a rule
// there first. A day removed or made a rest day since keeps its place for the rounds already
// finished; in the round under way it ends nothing. A workout that names no day ends nothing, and
// is listed with the round of the next older workout that counts. The other days a workout stood for
// count in the round they belong to, and are listed in none.
import './marker'
import type { ProgramRounds } from '../types'
import { workoutDay } from '../utils/dateUtils'
import { alsoDone, newestFirst, programRound, RoundWalk, type RoundWorkout } from './nextDay'
import { putBack, type ProgramDoc } from './programDoc'

type Round = ProgramRounds['rounds'][number]
type Listed = Round['workouts'][number]

export function programRounds(
  program: ProgramDoc, workouts: RoundWorkout[], page: { limit: number; offset?: number },
): ProgramRounds {
  const { limit, offset = 0 } = page
  const now = program.days
  const live = new Set(now.filter((d) => !d.is_rest_day).map((d) => d.id))
  // Every day the program still holds, a removed one back in its place. One that rests today may
  // have been trained before; a true rest day never was.
  const held = putBack(now.map((d) => d.id), program.removed_days).map((id) => ({ id, is_rest_day: false }))
  const due = now.length > 0 ? now[programRound(program, workouts).current_day_index].id : undefined
  const walk = new RoundWalk(held, Math.max(0, held.findIndex((d) => d.id === due)))
  walk.alone = live.size === 1 ? [...live][0] : undefined

  const rounds: Round[] = []
  let round: { current: boolean; workouts: Listed[] } = { current: true, workouts: [] }
  let loose: Listed[] = [] // waiting for an older workout that counts
  let underWay = true

  const finish = () => {
    if (round.workouts.length > 0) {
      const oldestFirst = [...round.workouts].reverse()
      rounds.push({ began: oldestFirst[0].day, current: round.current, workouts: oldestFirst })
    }
    round = { current: false, workouts: [] }
  }
  // What was passed over in the round under way counts for the finished ones.
  const passOver = () => {
    underWay = false
    const passed = loose
    loose = []
    passed.forEach(add)
  }
  function add(w: Listed): void {
    const day = w.program_day_id
    if (day === null || !walk.places.has(day) || (underWay && !live.has(day))) {
      loose.push(w)
      return
    }
    if (walk.step(day).ended) {
      finish()
      walk.next()
      if (underWay) {
        passOver()
        add(w)
        return
      }
      walk.step(day)
    }
    round.workouts.push(...loose, w)
    loose = []
    alsoDone(w).forEach(stoodFor)
  }
  function stoodFor(day: number): void {
    if (!walk.places.has(day) || (underWay && !live.has(day)) || !walk.step(day).ended) return
    finish()
    walk.next()
    if (underWay) passOver()
    walk.step(day)
  }

  for (const w of newestFirst(workouts, program.id)) {
    if (rounds.length > offset + limit) break
    add({
      workout_id: w.id,
      program_day_id: w.program_day_id ?? null,
      ...(w.covered_day_ids?.length && { covered_day_ids: w.covered_day_ids }),
      // A row without an offset is counted as UTC, as the server does.
      day: workoutDay({ started_at: w.started_at, tz_offset_minutes: w.tz_offset_minutes ?? 0 }),
    })
  }
  // The workouts ran out with the round under way still open and some passed over in it: a program
  // built again, or all resting now. Those belong to the rounds before it.
  if (underWay && loose.length > 0) {
    finish()
    walk.next()
    passOver()
  }
  // Workouts with nothing older that counts join the oldest round.
  if (rounds.length <= offset + limit) {
    round.workouts.push(...loose)
    finish()
  }
  return { rounds: rounds.slice(offset, offset + limit), more: rounds.length > offset + limit }
}
