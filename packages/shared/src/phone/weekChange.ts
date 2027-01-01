// A changed week as a document (docs/guides/sync.md). The rules and the screens know a program's days,
// lifts and sets by this phone's numbers; the document names them by uid, so it means the same on every
// phone. One document a change. None is deleted: one that was undone says so (`ended`), because what was
// trained under it is read by it, and the free weeks are counted from them.
import './marker'
import type { Program } from '../types'
import type { Change, ChangesHeld } from '../pro/types'
import { activeChange, dated } from '../pro/dated'
import { GONE, packChange, readChange, type Names, type WeekChangeDoc } from '../pro/weekDoc'
import { addDays } from '../utils/dateUtils'
import { plannedNumber, type PlannedNumber } from '../utils/trainingWeeks'
import { weekStartOf } from '../utils/weekPlan'
import type { StoredProgram, WorkoutDoc } from './documents'
import type { ExerciseBook } from './exercises'
import { isDay } from './limits'
import type { Doc, Reader, Writer } from './store'

function namesOf(program: Doc<StoredProgram>, book: ExerciseBook): { out: Names<number, string>; back: Names<string, number> } {
  const days = [...program.body.days, ...program.body.removed_days]
  const rows = days.flatMap((d) => [...d.exercises, ...d.removed])
  const both = (list: readonly { id: number; uid: string }[]) => ({
    out: new Map(list.map((r) => [r.id, r.uid])), back: new Map(list.map((r) => [r.uid, r.id])),
  })
  const [d, r, s] = [both(days), both(rows), both(rows.flatMap((x) => x.sets) as { id: number; uid: string }[])]
  return {
    out: { day: (n) => d.out.get(n) ?? '', row: (n) => r.out.get(n) ?? '', set: (n) => s.out.get(n), exercise: (n) => book.byNumber(n).uid },
    back: { day: (u) => d.back.get(u) ?? GONE, row: (u) => r.back.get(u) ?? GONE, set: (u) => s.back.get(u), exercise: (u) => book.byId(u).id },
  }
}

/** The planned numbers of days a week, the weeks agreed to with fewer among them: each is kept with the
 *  number it was changed to, and the week after asks for the usual one again. */
export async function withChanged(tx: Reader, numbers: PlannedNumber[], usual: number | undefined, today: string): Promise<PlannedNumber[]> {
  const held = await tx.list<WeekChangeDoc>('week_change')
  if (!held.length) return numbers
  const out = new Map(numbers.map((n) => [n.week, n]))
  const trained = await tx.list<WorkoutDoc>('workout')
  for (const program of await tx.list<StoredProgram>('program')) {
    // Only the dates are read here, so the days can stay as they are kept.
    const mine = held.filter((d) => d.body.program_uid === program.uid && d.day && isDay(d.day) && typeof d.body.to === 'string' && isDay(d.body.to))
      .map((d) => ({ ...d.body, kind: [], days: [], from: d.day! } as Change))
    const days = trained.flatMap((w) => (w.day && w.body.program_uid === program.uid ? [w.day] : []))
    const weeks = dated(mine, days, today, program.body as unknown as Program)
    for (const week of new Set(weeks.map((c) => weekStartOf(c.to)))) {
      const fewer = activeChange(weeks, addDays(week, 6))?.week_days
      const before = plannedNumber(numbers, week, usual)
      if (!Number.isInteger(fewer) || fewer! < 1 || fewer! >= before) continue
      const [last, next] = [addDays(week, -7), addDays(week, 7)]
      // The earliest number also speaks for the weeks before it.
      if (![...out.keys()].some((w) => w < week)) out.set(last, { week: last, days: before })
      if (!out.has(next)) out.set(next, { week: next, days: before })
      out.set(week, { week, days: fewer! })
    }
  }
  return [...out.values()].sort((a, b) => (a.week < b.week ? -1 : 1))
}

export async function changesHeld(tx: Reader, book: ExerciseBook): Promise<ChangesHeld> {
  const programs = new Map((await tx.list<StoredProgram>('program')).map((d) => [d.uid, d]))
  const names = new Map([...programs].map(([uid, d]) => [uid, namesOf(d, book).back]))
  const out: ChangesHeld = { programs: {}, counted: [] }
  const counted = new Set<string>()
  for (const doc of await tx.list<WeekChangeDoc>('week_change')) {
    const { program_uid, ...body } = doc.body
    if (typeof body.counted === 'string' && isDay(body.counted)) counted.add(body.counted)
    const program = programs.get(program_uid)
    if (!program || !doc.day) continue
    const read = isDay(doc.day) && isDay(body.to) && readChange(doc, names.get(program_uid)!, book.byNumber)
    if (read) (out.programs[program.n] ??= []).push(read)
  }
  out.counted = [...counted].sort()
  return out
}

/** Writes the changes that are new or not as they were. The same again is no edit (Writer.put). */
export async function saveChanges(tx: Writer, book: ExerciseBook, program: Doc<StoredProgram>, changes: readonly Change[]): Promise<void> {
  const names = namesOf(program, book).out
  for (const change of changes) {
    const { uid, from: day } = change
    const held = uid ? await tx.get<WeekChangeDoc>(uid) : null
    // Of one that is kept only its end can be new. Its days stay as they were written: a row that is
    // gone since must not lose its name.
    const body: WeekChangeDoc = held?.kind === 'week_change'
      ? { ...held.body, ...(change.ended && { ended: change.ended }) }
      : packChange(change, program.uid, names)
    await tx.put<WeekChangeDoc>({ kind: 'week_change', ...(uid && { uid }), day, body })
  }
}
