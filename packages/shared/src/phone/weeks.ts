// What the weeks in a row are counted from besides the workouts: the number of days planned from a
// Monday on, and the time somebody was ill or away. utils/trainingWeeks.ts counts; here is only how
// they are kept (docs/guides/phone.md).
import './marker'
import type { Phone } from '../backend'
import { weekStartOf } from '../utils/weekPlan'
import type { PhoneContext } from './context'
import { refusal } from './errors'
import { isDay } from './limits'
import type { Reader } from './store'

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

export function weeksApi(ctx: PhoneContext): Phone['weeks'] {
  const found = async (tx: Reader, uid: string) => {
    const doc = await tx.get<PauseDoc>(uid)
    if (doc?.kind !== 'pause') throw refusal('ENTRY_NOT_FOUND')
    return doc
  }
  return {
    held: () => ctx.read(async (tx) => ({
      numbers: (await tx.list<WeekNumberDoc>('week_number')).map((d) => ({ week: d.day!, days: d.body.days })),
      pauses: (await tx.list<PauseDoc>('pause')).map((d) => ({ uid: d.uid, from: d.day!, ...(d.body.to != null && { to: d.body.to }) })),
    })),
    savePause: async ({ uid, from, to = null }) => {
      if (unsound('pause', from, { to })) throw refusal('INVALID_DATE')
      return ctx.write(async (tx) => {
        if (uid) await found(tx, uid)
        return (await tx.put<PauseDoc>({ kind: 'pause', uid, day: from, body: { to } })).uid
      })
    },
    removePause: (uid) => ctx.write(async (tx) => { await tx.delete((await found(tx, uid)).uid) }),
  }
}
