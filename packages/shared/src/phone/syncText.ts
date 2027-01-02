// A document as it travels between phones (docs/guides/sync.md). What only means something on one
// phone, the numbers the screens use, is taken out of it, and what is left is written in one way: the
// same document is the same text on every phone, because of two versions edited in the same moment the
// larger text stands.
import './marker'
import type { SyncDoc } from '../backend'
import type { Doc, Writer } from './store'

type Body = Record<string, any>

/** JSON with the keys in order and nothing between them. */
export function ordered(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? 'null' : ordered(v))).join(',')}]`
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  const row = value as Body
  return `{${Object.keys(row).filter((k) => row[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${ordered(row[k])}`).join(',')}}`
}

const without = ({ id: _, ...row }: Body): Body => row

/** The rows of a program, removed ones too. */
const daysOf = (body: Body): Body[] => [...body.days, ...body.removed_days]
const rowsOf = (body: Body): Body[] => daysOf(body).flatMap((d) => [...d.exercises, ...d.removed])

/** A body with what is this phone's alone taken out: its numbers and what follows from them (`linked`),
 *  and the time zone it is in. What was removed together is named by uid instead. */
export function unnumbered(kind: string, body: Body): Body {
  const sets = (row: Body) => ({ ...without(row), sets: row.sets.map(without) })
  if (kind === 'workout') {
    const { program_id: _, program_day_id: __, covered_day_ids: ___, program_day_dropped, ...rest } = body
    return { ...rest, ...(program_day_dropped && !body.program_day_uid && { program_day_dropped }), exercises: body.exercises.map(sets) }
  }
  if (kind === 'program') {
    const uids = new Map<number, string>(rowsOf(body).map((r) => [r.id, r.uid]))
    const row = (r: Body) => ({ ...sets(r), ...(r.removed_with && { removed_with: r.removed_with.map((id: number) => uids.get(id) ?? '') }) })
    const day = (d: Body) => ({ ...without(d), exercises: d.exercises.map(row), removed: d.removed.map(row) })
    return { ...body, days: body.days.map(day), removed_days: body.removed_days.map(day) }
  }
  if (kind === 'settings') {
    const { timezone: _, ...rest } = body
    return rest
  }
  return body
}

/** The other way: each row takes the number the same row has here, else a new one. */
export function numbered(kind: string, body: Body, held: Body | null | undefined, next: () => number): Body {
  const numbers = (rows: Body[]) => {
    const here = new Map<string, number>(rows.map((r) => [r.uid, r.id]))
    return <R extends Body>(row: R) => ({ ...row, id: here.get(row.uid) ?? next() })
  }
  const setsIn = (rows: Body[]) => rows.flatMap((r) => r.sets)
  if (kind === 'workout') {
    const block = numbers(held?.exercises ?? [])
    const set = numbers(setsIn(held?.exercises ?? []))
    return { ...body, exercises: body.exercises.map((b: Body) => ({ ...block(b), sets: b.sets.map(set) })) }
  }
  if (kind === 'program') {
    const day = numbers(held ? daysOf(held) : [])
    const row = numbers(held ? rowsOf(held) : [])
    const set = numbers(held ? setsIn(rowsOf(held)) : [])
    const read = (d: Body): Body => {
      const rows = (list: Body[]) => list.map((r) => ({ ...row(r), sets: r.sets.map(set) }))
      return { ...day(d), exercises: rows(d.exercises), removed: rows(d.removed) }
    }
    const out: Body = { ...body, days: body.days.map(read), removed_days: body.removed_days.map(read) }
    const ids = new Map<string, number>(rowsOf(out).map((r) => [r.uid, r.id]))
    for (const r of rowsOf(out)) if (r.removed_with) r.removed_with = r.removed_with.map((uid: string) => ids.get(uid) ?? 0)
    return out
  }
  if (kind === 'settings' && held?.timezone) return { ...body, timezone: held.timezone }
  return body
}

/** The numbers this phone has for the program and day a workout names, where they are here. A day that
 *  is gone from a program that is not says so: the workout had one. */
export function linked(body: Body, program: Doc<any> | null | undefined): Body {
  const { program_id: _, program_day_id: __, covered_day_ids: ___, program_day_dropped, ...rest } = body
  const uid = body.program_day_uid
  const kept = program_day_dropped && !uid ? { program_day_dropped } : {}
  if (!program || program.kind !== 'program') return { ...rest, ...kept }
  // A workout keeps the number of a deleted program, as on the server, and loses the day.
  if (program.deleted_at) return { ...rest, ...kept, program_id: program.n }
  const days = daysOf(program.body)
  const day = days.find((d) => d.uid === uid)
  const covered = (Array.isArray(body.covered_day_uids) ? body.covered_day_uids : []).flatMap((u) => days.find((d) => d.uid === u)?.id ?? [])
  return { ...rest, ...kept, program_id: program.n, ...(covered.length > 0 && { covered_day_ids: covered }), ...(day ? { program_day_id: day.id } : uid && { program_day_dropped: true }) }
}

/** Links every workout anew after programs or workouts were written. No edit: a workout names its
 *  program and day by uid, and what it says itself does not change. */
export async function relink(tx: Writer, workouts?: readonly Doc<any>[]): Promise<void> {
  const programs = new Map((await tx.list<any>('program', { deleted: true })).map((d) => [d.uid, d]))
  for (const { uid, body } of workouts ?? await tx.list<any>('workout')) {
    const next = linked(body, programs.get(body.program_uid))
    if (['program_id', 'program_day_id', 'program_day_dropped', 'covered_day_ids'].some((key) => ordered(next[key] ?? null) !== ordered(body[key] ?? null))) await tx.refit(uid, next)
  }
}

export const toSync = ({ uid, kind, day, at, edited_at, deleted_at, body }: Omit<Doc<any>, 'n'>): SyncDoc => (deleted_at
  ? { uid, kind, day: null, at: null, edited_at, deleted_at, body: null }
  : { uid, kind, day, at, edited_at, deleted_at, body: unnumbered(kind, body) })

export const textOf = (doc: SyncDoc): string => ordered(doc)

/** How many bytes a text takes on its way. */
export function bytesOf(text: string): number {
  let n = text.length
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    // The two halves of a pair make four bytes together.
    if (c > 0x7f) n += c > 0x7ff && (c < 0xd800 || c > 0xdfff) ? 2 : 1
  }
  return n
}
