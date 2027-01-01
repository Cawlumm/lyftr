// A changed week as a document, the same on a phone and on a server of one's own (docs/guides/phone.md).
// The rules and the screens know days, lifts and sets by number; the document names them by the uid that
// lasts, so a restore or another phone reads the same week.
import type { Exercise, Program } from '../types'
import type { Change, ChangedDay, ChangedLift, Key, Reason, Values } from './types'

/** `day` is the first day it holds. The days are as in Change, with uids where that has numbers. */
export interface WeekChangeDoc extends Omit<Change, 'from' | 'days' | 'uid'> {
  program_uid: string
  days: Record<string, any>[]
}

/** What stands for a row that is gone for good: no row has it. */
export const GONE = -1

export interface Names<From, To> {
  day(v: From): To
  row(v: From): To
  set(v: From): To | undefined
  exercise(v: From): To
}

/** A lift's key is its row and its exercise (pro/types.ts liftKey). */
const keyWith = (key: Key, row: (v: string) => string | number, exercise: (v: string) => string | number): Key => {
  const at = key.indexOf(':')
  return `${row(key.slice(0, at))}:${exercise(key.slice(at + 1))}`
}

const packValues = (v: Values | undefined, n: Names<number, string>) => {
  if (!v) return undefined
  const { exercise_id, ...rest } = v
  return { ...rest, ...(exercise_id != null && { exercise: n.exercise(exercise_id) }) }
}

function packDay(day: ChangedDay & { ease?: number }, n: Names<number, string>): Record<string, any> {
  const key = (k: Key) => keyWith(k, (v) => n.row(Number(v)), (v) => n.exercise(Number(v)))
  const { id: _, program_id: __, client_id: ___, uid: _u, name: ____, order_index: _____, is_rest_day: ______, covers, exercises, why, missing, ...rest } = day
  return {
    ...rest,
    covers: covers.map((c) => n.day(Number(c))),
    exercises: exercises.map(({ id, exercise_id, exercise: _e, program_day_id: _p, client_id: _c, uid: _u, order_index: _o, sets, standsFor, ...lift }) => ({
      ...lift,
      ...(id != null && { row: n.row(id) }),
      exercise: n.exercise(exercise_id),
      ...(standsFor && { stands_for: key(standsFor) }),
      sets: sets.map(({ id: set, suggested_reps: _r, suggested_weight: _w, suggested_is_pr: _i, uid: _u, ...s }) => ({ ...s, ...(set != null && { set: n.set(set) }) })),
    })),
    why: why.map(({ exercise_id, lift, from, to, ...r }) => ({
      ...r, lift: key(lift), exercise: n.exercise(exercise_id), from: packValues(from, n), to: packValues(to, n),
    })),
    ...(missing && { missing: missing.map(({ exercise_id, ...m }) => ({ ...m, exercise: n.exercise(exercise_id) })) }),
  }
}

function readDay(day: Record<string, any>, n: Names<string, number>, exerciseOf: (id: number) => Exercise): ChangedDay {
  const key = (k: Key) => keyWith(k, n.row, n.exercise)
  const values = (v: any): Values | undefined => {
    if (!v) return undefined
    const { exercise, ...rest } = v
    return { ...rest, ...(exercise && { exercise_id: n.exercise(exercise) }) }
  }
  const { covers, exercises, why, missing, ...rest } = day
  const ids: number[] = covers.map(n.day)
  return {
    ...rest,
    id: ids[ids.length - 1],
    name: '',
    order_index: 0,
    is_rest_day: false,
    covers: ids.map(String),
    exercises: exercises.map(({ row, exercise, stands_for, sets, ...lift }: any, i: number): ChangedLift => {
      const exercise_id = n.exercise(exercise)
      return {
        ...lift,
        ...(row != null && { id: n.row(row) }),
        exercise_id,
        exercise: exerciseOf(exercise_id),
        order_index: i,
        ...(stands_for && { standsFor: key(stands_for) }),
        sets: sets.map(({ set, ...s }: any) => {
          const id = set == null ? undefined : n.set(set)
          return { ...s, ...(id != null && { id }) }
        }),
      }
    }),
    why: why.map(({ lift, exercise, from, to, ...r }: any): Reason => {
      const [was, now] = [values(from), values(to)]
      return { ...r, lift: key(lift), exercise_id: n.exercise(exercise), ...(was && { from: was }), ...(now && { to: now }) }
    }),
    ...(missing && { missing: missing.map(({ exercise, ...m }: any) => ({ ...m, exercise_id: n.exercise(exercise) })) }),
  } as ChangedDay
}

export const packChange = ({ uid: _, from: __, hold: ___, days, ...change }: Change, program_uid: string, names: Names<number, string>): WeekChangeDoc =>
  JSON.parse(JSON.stringify({ ...change, program_uid, days: days.map((d) => packDay(d, names)) }))

/** Null for what a newer app wrote in a way this one cannot read: the plan stands as it is. */
export function readChange(doc: { uid: string; day: string | null; body: WeekChangeDoc }, names: Names<string, number>, exerciseOf: (id: number) => Exercise): Change | null {
  const { program_uid: _, days, ...body } = doc.body
  try {
    return { ...body, uid: doc.uid, from: doc.day!, kind: body.kind ?? [], days: days.map((d) => readDay(d, names, exerciseOf)) }
  } catch {
    return null
  }
}

/** The exercises a document names. */
export const exercisesIn = (body: WeekChangeDoc): string[] => {
  const out = new Set<string>()
  for (const d of body.days ?? []) for (const l of [...(d.exercises ?? []), ...(d.why ?? []), ...(d.missing ?? [])]) if (l.exercise) out.add(l.exercise)
  return [...out]
}

const bare = <T extends { uid?: string }>(row: T): T => (row.uid === undefined ? row : { ...row, uid: undefined })
/** An exercise the rules know by number. Its lasting id is kept beside it: a started workout gets it back,
 *  and its drawn figure is found by it. */
export const bareExercise = (e: Exercise): Exercise => (e.uid === undefined ? e : { ...e, uid: undefined, lasting_uid: e.uid } as Exercise)
/** The exercise as the server names it. */
export const wholeExercise = <E extends Exercise | undefined>(e: E): E => {
  if (!e || !('lasting_uid' in e)) return e
  const { lasting_uid, ...rest } = e as Exercise & { lasting_uid?: string }
  return { ...rest, uid: lasting_uid } as E
}

/** The program without its lasting ids. A server may be older than they are, and a week changed then
 *  must still be read after it is updated: on a phone everything is named by number (types.ts keyOf). */
export const numbered = <P extends Program>(program: P): P => ({
  ...program,
  days: (program.days ?? []).map((d) => ({
    ...bare(d), exercises: (d.exercises ?? []).map((l) => ({ ...bare(l), exercise: l.exercise && bareExercise(l.exercise), sets: (l.sets ?? []).map(bare) })),
  })),
})

/** A program's names as a server gives them. An exercise without a lasting id cannot be named, and
 *  asking for it throws. */
export function namesIn(program: Program, exercises: Iterable<Exercise>) {
  const rows = (program.days ?? []).flatMap((d) => d.exercises ?? [])
  const known = [...exercises, ...rows.map((r) => r.exercise)].filter((e) => e?.uid)
  const both = (list: readonly { id?: number; uid?: string }[]) => ({
    out: new Map(list.map((r) => [r.id, r.uid])), back: new Map(list.map((r) => [r.uid, r.id])),
  })
  const [d, r, s, e] = [both(program.days ?? []), both(rows), both(rows.flatMap((x) => x.sets ?? [])), both(known)]
  const must = <T>(v: T | undefined): T => {
    if (v === undefined) throw new Error('an exercise without a name that lasts')
    return v
  }
  const byId = new Map(known.map((x) => [x.id, x]))
  const out: Names<number, string> = { day: (n) => d.out.get(n) ?? '', row: (n) => r.out.get(n) ?? '', set: (n) => s.out.get(n), exercise: (n) => must(e.out.get(n)) }
  const back: Names<string, number> = { day: (u) => d.back.get(u) ?? GONE, row: (u) => r.back.get(u) ?? GONE, set: (u) => s.back.get(u), exercise: (u) => must(e.back.get(u)) }
  return { out, back, exerciseOf: (id: number) => bareExercise(must(byId.get(id))) }
}
