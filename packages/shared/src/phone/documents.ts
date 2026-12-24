// How a workout and a program lie on the phone, and how they are read back. A document names an
// exercise by its lasting id, and everything inside it has a number the screens use and a uid that
// means the same everywhere.
import './marker'
import type { Set as LoggedSet, Workout, WorkoutExercise } from '../types'
import { addDays } from '../utils/dateUtils'
import { uuidV4 } from '../utils/uuid'
import type { PhoneContext } from './context'
import { refusal } from './errors'
import { exerciseBook, type ExerciseBook } from './exercises'
import type { DayDoc, ProgramDoc, ProgramRow, RemovedDay, RemovedRow } from './programDoc'
import type { Doc, Reader, Writer } from './store'
import { workoutSummaries } from './summaries'
import { utcInstant } from './workoutDocs'

export const PHONE_USER_ID = 1

/** A request as it would arrive at a server: what JSON leaves out is left out, NaN is null. */
export const sentBody = <T>(data: T): any => JSON.parse(JSON.stringify(data ?? {}))

/** The name search of the server's lists (LIKE), asked of the rule that already has it. */
export const nameHas = (name: string, q: string | undefined): boolean =>
  !q || workoutSummaries([{ id: 1, name, duration: 0, started_at: '2000-01-01T00:00:00Z', created_at: '', exercises: [] }], { q }).length > 0

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** A calendar day as a query names it. */
export const isDay = (v: string) => DAY.test(v) && addDays(v, 0) === v

/** A sent moment as it is stored; none when the call sent none, or Go's zero, which is no time. */
export function sentInstant(iso: string | null | undefined): string | undefined {
  if (!iso || iso.startsWith('0001-01-01T00:00:00')) return undefined
  // The server cannot read it either.
  if (Number.isNaN(Date.parse(iso))) throw refusal('VALIDATION_FAILED')
  return utcInstant(iso)
}

/** The server's page sizes (controllers/entrance.go pageQuery). */
export const pageSize = (limit: number | undefined, usual: number, most: number, over: number) =>
  limit && limit >= 1 ? (limit <= most ? limit : over) : usual

export const pageStart = (offset: number | undefined) => (offset && offset > 0 ? offset : 0)

/** The uid a new document takes: the client's, unless a document holds it already. */
export const freeUid = async (tx: Reader, clientId: string | undefined): Promise<string> =>
  clientId && !(await tx.get(clientId, { deleted: true })) ? clientId : uuidV4()

export interface StoredSet {
  id: number
  uid: string
  set_number: number
  reps: number
  weight: number
  duration: number
  distance: number
  rpe: number
  is_warmup: boolean
  client_id?: string
}

export interface StoredBlock {
  id: number
  uid: string
  /** The exercise's lasting id. */
  exercise: string
  order_index: number
  notes: string
  rest_seconds: number
  superset_group: number | null
  sets: StoredSet[]
}

export interface WorkoutDoc {
  name: string
  notes: string
  duration: number
  started_at: string
  tz_offset_minutes: number
  created_at: string
  /** The number this phone knows the program by, and the uid it has everywhere. */
  program_id?: number
  program_uid?: string
  program_day_id?: number
  program_day_uid?: string
  program_day_dropped?: boolean
  client_id?: string
  exercises: StoredBlock[]
}

/** A workout as the rules read it: the API's shape with its program kept, everything current. */
export type PhoneWorkout = Workout & { program_id?: number; program_day_id?: number; program_day_dropped?: boolean }

export function storedWorkout(doc: Doc<WorkoutDoc>, book: ExerciseBook): PhoneWorkout {
  const { exercises, client_id: _c, program_uid: _p, program_day_uid: _d, ...body } = doc.body
  return {
    ...body,
    id: doc.n,
    user_id: PHONE_USER_ID,
    exercises: exercises.map(({ uid: _, exercise, sets, ...block }): WorkoutExercise => {
      const found = book.byId(exercise)
      return {
        ...block,
        workout_id: doc.n,
        exercise_id: found.id,
        exercise: found,
        sets: sets.map(({ uid: __, ...set }) => ({ ...set, workout_exercise_id: block.id })),
      }
    }),
  }
}

/** Every workout as the rules take them. */
export async function loggedWorkouts(ctx: PhoneContext, tx: Reader, book?: ExerciseBook): Promise<PhoneWorkout[]> {
  const known = book ?? (await exerciseBook(ctx, tx))
  return (await ctx.workouts(tx)).map((d) => storedWorkout(d, known))
}

// The server leaves a zero and an empty text out of an answer.
const without = <T extends object>(row: T, keys: (keyof T)[]): T => {
  const out = { ...row }
  for (const key of keys) if (!out[key]) delete out[key]
  return out
}

export const answerSet = (set: LoggedSet): LoggedSet =>
  without(set, ['reps', 'weight', 'duration', 'distance', 'rpe', 'client_id'])

/** A workout as GET answers it, which leaves its program out. */
export function answerWorkout(workout: PhoneWorkout): Workout {
  const { program_id: _p, program_day_id: _d, program_day_dropped: _x, ...w } = workout
  return without({
    ...w,
    exercises: (w.exercises ?? []).map((b) => without({ ...b, sets: b.sets.map(answerSet) }, ['notes'])),
  }, ['notes'])
}

export interface StoredRow extends Omit<ProgramRow, 'exercise_id' | 'sets'> {
  uid: string
  exercise: string
  sets: (ProgramRow['sets'][number] & { uid: string })[]
}
export type StoredRemovedRow = StoredRow & Pick<RemovedRow, 'removed_at' | 'at' | 'removed_with'>
export interface StoredDay extends Omit<DayDoc, 'exercises' | 'removed'> {
  uid: string
  exercises: StoredRow[]
  removed: StoredRemovedRow[]
}
export type StoredRemovedDay = StoredDay & Pick<RemovedDay, 'removed_at' | 'at'>

export interface StoredProgram extends Omit<ProgramDoc, 'id' | 'days' | 'removed_days'> {
  /** What a starter plan was asked for under. */
  client_id?: string
  days: StoredDay[]
  removed_days: StoredRemovedDay[]
}

const readRow = (book: ExerciseBook) => <R extends StoredRow>({ uid: _, exercise, sets, ...row }: R) => ({
  ...row,
  exercise_id: book.byId(exercise).id,
  sets: sets.map(({ uid: __, ...set }) => ({ ...set })),
})

const readDay = (book: ExerciseBook) => <D extends StoredDay>({ uid: _, exercises, removed, ...day }: D) => ({
  ...day,
  exercises: exercises.map(readRow(book)),
  removed: removed.map(readRow(book)),
})

/** The program as the rules take it. */
export function programOf(doc: Doc<StoredProgram>, book: ExerciseBook): ProgramDoc {
  const { days, removed_days, client_id: _, ...body } = doc.body
  return {
    ...body,
    id: doc.n,
    days: days.map(readDay(book)),
    removed_days: removed_days.map(readDay(book)),
    gone_client_ids: [...body.gone_client_ids],
  }
}

/** Writes a program the rules answered. Days, exercises and sets keep the uid they had. */
export async function saveProgram(
  tx: Writer, book: ExerciseBook, program: ProgramDoc, held: Doc<StoredProgram> | null, clientId?: string,
): Promise<Doc<StoredProgram>> {
  // One map for each, as numbers are only unique within a kind on a phone that loaded a file.
  const uids = { day: new Map<number, string>(), row: new Map<number, string>(), set: new Map<number, string>() }
  for (const day of held ? [...held.body.days, ...held.body.removed_days] : []) {
    uids.day.set(day.id, day.uid)
    for (const row of [...day.exercises, ...day.removed]) {
      uids.row.set(row.id, row.uid)
      for (const set of row.sets) uids.set.set(set.id!, set.uid)
    }
  }
  const writeRow = <R extends ProgramRow>({ exercise_id, sets, ...row }: R) => ({
    ...row,
    uid: uids.row.get(row.id) ?? uuidV4(),
    exercise: book.byNumber(exercise_id).uid,
    sets: sets.map((s) => ({ ...s, uid: uids.set.get(s.id!) ?? uuidV4() })),
  })
  const writeDay = <D extends DayDoc>({ exercises, removed, ...day }: D) => ({
    ...day,
    uid: uids.day.get(day.id) ?? uuidV4(),
    exercises: exercises.map(writeRow),
    removed: removed.map(writeRow),
  })
  const { id: _, days, removed_days, ...body } = program
  const own = held?.body.client_id ?? clientId
  return tx.put<StoredProgram>({
    kind: 'program',
    uid: held?.uid ?? (await freeUid(tx, clientId)),
    at: program.created_at,
    body: {
      ...body,
      ...(own && { client_id: own }),
      days: days.map(writeDay),
      removed_days: removed_days.map(writeDay),
    },
  })
}

/** Stores the links a change of program dropped: `after` is what the rule answered for `before`. */
export async function saveLinks(
  tx: Writer, docs: readonly Doc<WorkoutDoc>[], before: readonly PhoneWorkout[], after: readonly PhoneWorkout[],
): Promise<void> {
  const changed = new Map(after.filter((w, i) => w !== before[i]).map((w) => [w.id, w]))
  for (const doc of docs) {
    const now = changed.get(doc.n)
    if (!now) continue
    const { program_day_id: _, program_day_uid: __, ...body } = doc.body
    await tx.put<WorkoutDoc>({
      kind: 'workout', uid: doc.uid, day: doc.day, at: doc.at,
      body: { ...body, ...(now.program_day_dropped && { program_day_dropped: true }) },
    })
  }
}
