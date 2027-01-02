// What the weeks in a row are counted from besides the workouts: the number of days planned from a
// Monday on, and the time somebody was ill or away. utils/trainingWeeks.ts counts; here is only how
// they are kept (docs/guides/phone.md).
import './marker'
import type { Phone } from '../backend'
import { addDays, dateToDay } from '../utils/dateUtils'
import { changedNumber, plannedNumber, plannedNumberUid, type PlannedNumber } from '../utils/trainingWeeks'
import { weekStartOf } from '../utils/weekPlan'
import type { PhoneContext } from './context'
import { refusal } from './errors'
import type { StoredProgram } from './documents'
import { exerciseBook } from './exercises'
import { isDay } from './limits'
import { changesHeld, saveChanges, withChanged } from './weekChange'
import type { Reader, Writer } from './store'

/** `day` is the Monday. */
export interface WeekNumberDoc { days: number }
/** `day` is the first day; `to` the last, null while it lasts. */
export interface PauseDoc { to: string | null }

const day = (v: unknown): v is string => typeof v === 'string' && isDay(v)

/** Whether such a document cannot be counted with. Asked of what comes from a phone or a file as well. */
export function unsound(kind: string, from: string | null, body: any): boolean {
  if (kind === 'week_number') return !day(from) || weekStartOf(from) !== from || !Number.isInteger(body?.days) || body.days < 1 || body.days > 7
  if (kind === 'pause') return !day(from) || (body?.to != null && (!day(body.to) || body.to < from))
  return false
}

const numbersHeld = async (tx: Reader): Promise<PlannedNumber[]> =>
  (await tx.list<WeekNumberDoc>('week_number')).map((d) => ({ week: d.day!, days: d.body.days }))

/**
 * Keeps how many days are planned from now on, in the write that changes the setting. `before` is the
 * setting until now. A number nobody chose is derived, so it stands over none chosen on another phone
 * (docs/guides/sync.md).
 */
export async function keepPlannedNumbers(tx: Writer, before: number | undefined, days: number, today: string): Promise<void> {
  const held = await numbersHeld(tx)
  const trained = (await tx.list('workout')).flatMap((d) => (d.day ? [d.day] : []))
  // The setting speaks for every week until there is something to keep apart from it.
  if (!held.length && !trained.length) return

  const week = weekStartOf(today)
  const old = plannedNumber(held, week, before)
  const rows = changedNumber({ numbers: held, trained, today, daysPerWeek: before }, days)
  const follows = (n: PlannedNumber) => n.week === week && n.days === old
  const doc = (n: PlannedNumber) => ({ kind: 'week_number' as const, uid: plannedNumberUid(n.week), day: n.week, body: { days: n.days } })

  const chosen = rows.filter((n) => !follows(n))
  const derived = rows.filter((n) => follows(n) && !held.some((h) => h.week === week))
  // The earliest number also speaks for the weeks before it, and one just chosen must not.
  const first = chosen[0]?.week
  if (first && ![...held, ...derived].some((n) => n.week < first)) {
    const last = addDays(first, -7)
    derived.push({ week: last, days: plannedNumber(held, last, before) })
  }
  for (const n of derived) await tx.derive<WeekNumberDoc>(doc(n))
  for (const n of chosen) await tx.put<WeekNumberDoc>(doc(n))
}

export function weeksApi(ctx: PhoneContext): Phone['weeks'] {
  const found = async (tx: Reader, uid: string) => {
    const doc = await tx.get<PauseDoc>(uid)
    if (doc?.kind !== 'pause') throw refusal('ENTRY_NOT_FOUND')
    return doc
  }
  return {
    held: () => ctx.read(async (tx) => ({
      numbers: await withChanged(tx, await numbersHeld(tx), (await tx.list<{ days_per_week?: number }>('settings'))[0]?.body.days_per_week, dateToDay(ctx.now())),
      pauses: (await tx.list<PauseDoc>('pause')).map((d) => ({ uid: d.uid, from: d.day!, ...(d.body.to != null && { to: d.body.to }) })),
    })),
    savePause: async ({ uid, from, to = null }) => {
      if (unsound('pause', from, { to })) throw refusal('INVALID_DATE')
      return ctx.write(async (tx) => {
        if (uid) await found(tx, uid)
        return (await tx.put<PauseDoc>({ kind: 'pause', uid, day: from, body: { to } })).uid
      })
    },
    changes: () => ctx.read(async (tx) => changesHeld(tx, await exerciseBook(ctx, tx))),
    saveChanges: (programId, changes) => ctx.write(async (tx) => {
      const program = await tx.byNumber<StoredProgram>('program', programId)
      if (!program) throw refusal('PROGRAM_NOT_FOUND')
      const book = await exerciseBook(ctx, tx)
      await saveChanges(tx, book, program, changes)
      return changesHeld(tx, book)
    }),
    removePause: (uid) => ctx.write(async (tx) => { await tx.delete((await found(tx, uid)).uid) }),
  }
}
