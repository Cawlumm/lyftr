// What becomes of a document that came from another phone. This is the one home of the rule; the
// server knows nothing of it. cases/syncMerge.json and cases/syncPhones.json say what it answers, and
// the server's own tests run them too.
import './marker'
import type { SyncDoc } from '../backend'
import { retire, retireProgramRows } from './retired'
import { only } from './singles'
import { justAfter, UNSENT, type Doc, type Kind, type Unsent, type Writer } from './store'
import { linked, numbered, textOf, toSync } from './syncText'

/** The later edit stands, a deletion being one too. In the same moment, the larger text. */
export const wins = (a: SyncDoc, b: SyncDoc): boolean =>
  (a.edited_at !== b.edited_at ? a.edited_at > b.edited_at : textOf(a) > textOf(b))

/** The one that gives way to another of its kind is deleted, just after its last edit: every phone
 *  makes the same mark by itself, and an edit made later elsewhere still brings it back. */
const givenWay = (doc: SyncDoc): SyncDoc => {
  const at = justAfter(doc.edited_at)
  return { uid: doc.uid, kind: doc.kind, day: null, at: null, edited_at: at, deleted_at: at, body: null }
}

// Two exercises of one name both stay: workouts name them by uid, and taking one away would mean
// rewriting every workout that has it.
const single = (doc: SyncDoc): string | null =>
  (doc.deleted_at || !doc.body || doc.kind === 'exercise' ? null : only(doc.kind as Kind, doc.day, doc.body))

const SINGLES: Kind[] = ['weight', 'tracking', 'settings', 'favourite', 'own_food']

/** The ids things were saved by: gone from a document, they must not make a row again here. */
const savedBy = (doc: Doc<any> | null): string[] => {
  if (!doc || doc.deleted_at) return []
  const sets = doc.kind === 'workout' ? doc.body.exercises.flatMap((b: any) => b.sets) : []
  return [doc.body.client_id, ...sets.map((s: any) => s.client_id)].filter(Boolean)
}

const readable = (doc: SyncDoc): boolean =>
  !!doc && typeof doc.uid === 'string' && !!doc.uid && typeof doc.kind === 'string' && typeof doc.edited_at === 'string'
  && (typeof doc.deleted_at === 'string' || (!!doc.body && typeof doc.body === 'object' && !Array.isArray(doc.body)))

/** Only what a document has, and nothing in a deleted one, as toSync writes it. */
const asSent = ({ uid, kind, day, at, edited_at, deleted_at, body }: SyncDoc): SyncDoc => (deleted_at
  ? { uid, kind, day: null, at: null, edited_at, deleted_at, body: null }
  : { uid, kind, day: day ?? null, at: at ?? null, edited_at, deleted_at: null, body })

/**
 * Writes what came into the store, in the write it is given. `joining`: this phone has not been in
 * step with the account before, so the account's settings stand over the ones chosen here. Two that
 * the account itself sent are judged as everywhere.
 * Answers the kinds that changed.
 */
export async function receive(tx: Writer, came: readonly SyncDoc[], joining = false): Promise<Set<string>> {
  const changed = new Set<string>()
  const taken = new Map<string, Doc<any>>()
  const chosenHere = new Set(joining ? (await tx.unsent(1000, 'settings')).map((d) => d.uid) : [])
  for (const kind of SINGLES) {
    for (const doc of await tx.list(kind)) {
      const key = single(toSync(doc))
      if (key) taken.set(key, doc)
    }
  }

  const write = async (doc: SyncDoc, held: Doc<any> | null, body: any, unsent: Unsent) => {
    await tx.place({ ...doc, kind: doc.kind as Kind, body }, unsent)
    changed.add(doc.kind)
    const now = new Set(doc.deleted_at ? [] : savedBy({ ...doc, kind: doc.kind as Kind, n: 0, body }))
    await retire(tx, [...savedBy(held), ...(doc.deleted_at ? [doc.uid] : [])].filter((id) => !now.has(id)))
    if (held?.kind === 'program' && !held.deleted_at && doc.deleted_at) await retireProgramRows(tx, held.body.gone_client_ids)
  }

  for (const raw of came) {
    if (!readable(raw)) { console.warn('[sync] a document that cannot be read was passed over'); continue }
    const doc = asSent(raw)
    const held = await tx.get<any>(doc.uid, { deleted: true })
    if (held) {
      const mine = toSync(held)
      if (textOf(mine) === textOf(doc)) { await tx.mark(doc.uid, doc.edited_at, UNSENT.taken); continue }
      if (!wins(doc, mine)) continue
    }
    let body: any = null
    try {
      if (!doc.deleted_at) body = numbered(doc.kind, doc.body!, held?.kind === doc.kind ? held.body : null, () => tx.nextNumber())
    } catch {
      console.warn(`[sync] a ${doc.kind} that cannot be read was passed over`)
      continue
    }
    await write(doc, held, body, UNSENT.taken)

    const before = held && !held.deleted_at ? single(toSync(held)) : null
    if (before && taken.get(before)?.uid === doc.uid) taken.delete(before)
    const key = single(doc)
    if (!key) continue
    const now = (await tx.get<any>(doc.uid))!
    const other = taken.get(key)
    if (!other) { taken.set(key, now); continue }
    const theirs = toSync(other)
    const stands = chosenHere.has(other.uid) || wins(doc, theirs)
    const [loser, gone] = stands ? [other, theirs] : [now, doc]
    taken.set(key, stands ? now : other)
    await write(givenWay(gone), loser, null, UNSENT.waiting)
  }

  // A workout and its program may come in either order.
  if (changed.has('workout') || changed.has('program')) {
    const programs = new Map((await tx.list<any>('program')).map((d) => [d.uid, d]))
    for (const { uid, body } of await tx.list<any>('workout')) {
      const next = linked(body, programs.get(body.program_uid))
      if (next.program_id !== body.program_id || next.program_day_id !== body.program_day_id) await tx.refit(uid, next)
    }
  }
  return changed
}
