// Which day of a program is due, and which are done this round. The server answers the same
// (backend/stores/program.go currentDayIndex, program_round.go), and cases/nextDay.json holds both
// to it: change a rule there first.
import './marker'


export interface RoundDay {
  id: number
  is_rest_day: boolean
}

export interface RoundWorkout {
  id: number
  started_at: string
  tz_offset_minutes?: number
  program_id?: number
  program_day_id?: number
  /** Its day was deleted from the program, so where it stood in the round is unknown. */
  program_day_dropped?: boolean
  /** Every day a workout made of several stood for, its own the last. */
  covered_day_ids?: number[]
}

/** The other days a workout stood for, newest first: they count as done just before it. */
export const alsoDone = (w: { program_day_id?: number | null; covered_day_ids?: number[] }): number[] =>
  (w.covered_day_ids ?? []).filter((day) => day !== w.program_day_id).reverse()

export interface Round {
  current_day_index: number
  done_day_ids: number[]
}

/** The program's workouts, newest first; a tie goes to the one made later. */
export const newestFirst = <W extends RoundWorkout>(workouts: W[], programId: number): W[] =>
  workouts
    .filter((w) => w.program_id === programId)
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at) || b.id - a.id)

/**
 * Goes back through a program's workouts and says where each round ends: the one rule, for the
 * round of now and for the past ones (programRounds.ts).
 */
export class RoundWalk {
  /** Workout day id to its place among the days. */
  readonly places = new Map<number, number>()
  /** The earliest place counted in this round, or where it is to start under. */
  private low: number
  private any = false
  /** The one workout day of a program that has only one. */
  alone: number | undefined

  constructor(days: RoundDay[], due: number) {
    this.low = due
    days.forEach((d, i) => {
      if (!d.is_rest_day) this.places.set(d.id, i)
    })
    this.alone = this.places.size === 1 ? [...this.places.keys()][0] : undefined
  }

  /**
   * Takes the next older workout's day. `counted`: it adds a day to the round being walked.
   * `ended`: it does not belong to that round, which is over; call next() before stepping it again.
   */
  step(day: number): { counted: boolean; ended: boolean } {
    const place = this.places.get(day)
    if (place === undefined) return { counted: false, ended: false }
    if (place < this.low) {
      this.low = place
      this.any = true
      return { counted: true, ended: false }
    }
    // With one workout day, doing it again is the next round.
    return { counted: false, ended: !(place === this.low && this.any && day !== this.alone) }
  }

  /** Starts the round before the one that ended: any day may be its last. */
  next(): void {
    this.low = Number.MAX_SAFE_INTEGER
    this.any = false
  }
}

/** `days` in program order, without removed ones. */
export function programRound(program: { id: number; days: RoundDay[] }, workouts: RoundWorkout[]): Round {
  const trainable = program.days.flatMap((d, i) => (d.is_rest_day ? [] : [i]))
  if (trainable.length === 0) return { current_day_index: 0, done_day_ids: [] }

  const walked = newestFirst(workouts, program.id)
  const places = new RoundWalk(program.days, 0).places
  const placeOf = (w: RoundWorkout) => (w.program_day_id == null ? undefined : places.get(w.program_day_id))

  // The day after the last one trained is due. A workout that names no day (from before day
  // tracking) moves it on by one.
  const last = walked.findIndex((w) => placeOf(w) !== undefined)
  const since = last < 0 ? walked : walked.slice(0, last)
  const unnamed = since.filter((w) => w.program_day_id == null && !w.program_day_dropped).length
  const next = last < 0 ? 0 : trainable.indexOf(placeOf(walked[last])!) + 1
  const due = trainable[(next + unnamed) % trainable.length]

  const walk = new RoundWalk(program.days, due)
  const done: number[] = []
  for (const day of walked.flatMap((w) => [...(w.program_day_id == null ? [] : [w.program_day_id]), ...alsoDone(w)])) {
    const { counted, ended } = walk.step(day)
    if (counted) done.push(day)
    if (ended) break
  }
  return { current_day_index: due, done_day_ids: done }
}
