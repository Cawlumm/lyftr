// Writes a backup file's contents into the store, in the write it is given (all or nothing). It adds
// what is missing and deletes nothing: of two of a thing the later edit holds, and what was deleted
// here stays deleted unless asked for.
import './marker'
import type { BackupContents, FileDoc } from './backupFile'
import { derivedUid } from './backupFile'
import { retire, retired, retireProgramRows } from './retired'
import { only } from './singles'
import type { Doc, Kind, Reader, Writer } from './store'
import { linked, numbered, unnumbered } from './syncText'

const LOGGED: Kind[] = ['workout', 'program', 'weight', 'food', 'favourite', 'own_food', 'exercise']

/** Removed or replaced on this phone, under its uid or the id it was saved by. */
const wasRetired = async (tx: Reader, uid: string, body: any) =>
  (await retired(tx, uid)) || (!!body.client_id && (await retired(tx, body.client_id)))

/** Whether a load would add and change nothing. Never on a phone with nothing logged. */
export async function allHere(tx: Reader, file: BackupContents): Promise<boolean> {
  const live = (await tx.every()).filter((d) => !d.deleted_at)
  if (!live.some((d) => LOGGED.includes(d.kind))) return false
  const here = new Map(live.map((d) => [d.uid, d]))
  const taken = new Map(live.map((d) => [only(d.kind, d.day, d.body), d]))
  return file.docs.every((doc) => {
    // With something logged the settings held stay.
    if (doc.kind === 'settings') return true
    let there = here.get(doc.uid)
    if (there && there.kind !== doc.kind) there = here.get(derivedUid(doc.kind, doc.uid))
    const key = only(doc.kind, doc.day, doc.body)
    there ??= key ? taken.get(key) : undefined
    return !!there && !(doc.edited_at && doc.edited_at > there.edited_at)
  })
}

/** Whether the file holds everything logged here, as late or later. So a phone with nothing logged. */
export async function covers(tx: Reader, file: BackupContents): Promise<boolean> {
  const inFile = new Map(file.docs.map((d) => [d.uid, d.edited_at]))
  return (await tx.every()).every((d) => !!d.deleted_at || !LOGGED.includes(d.kind) || d.edited_at <= (inFile.get(d.uid) ?? ''))
}

/** How many rows of the file were deleted on this phone. */
export async function deletedHere(tx: Reader, file: BackupContents): Promise<number> {
  const all = await tx.every()
  const gone = new Set(all.filter((d) => d.deleted_at).map((d) => d.uid))
  const live = all.filter((d) => !d.deleted_at)
  const here = new Set(live.map((d) => d.uid))
  const taken = new Set(live.map((d) => only(d.kind, d.day, d.body)))
  let n = 0
  for (const doc of file.docs) {
    // What is live here, or has another in its place, is not brought back.
    const key = only(doc.kind, doc.day, doc.body)
    if (here.has(doc.uid) || (key && taken.has(key))) continue
    if (gone.has(doc.uid) || (await wasRetired(tx, doc.uid, doc.body))) n++
  }
  return n
}

export async function loadBackup(
  tx: Writer, file: BackupContents, { bringBackDeleted = false, now }: { bringBackDeleted?: boolean; now: string },
): Promise<void> {
  const held = new Map<string, Doc<any>>()
  const singles = new Map<string, Doc<any>>()
  const note = (doc: Doc<any>) => {
    held.set(doc.uid, doc)
    const key = doc.deleted_at ? null : only(doc.kind, doc.day, doc.body)
    if (key) singles.set(key, doc)
  }
  const before = await tx.every()
  before.forEach(note)
  const empty = !before.some((d) => !d.deleted_at && LOGGED.includes(d.kind))

  /** Exercises that are one here already, by the uid the file has them under. */
  const alias = new Map<string, string>()
  const exercise = (uid: string) => alias.get(uid) ?? uid

  const later = (doc: FileDoc, there: Doc<any>) => !!doc.edited_at && doc.edited_at > there.edited_at

  const write = async (doc: FileDoc, prepare: (body: any) => any = (body) => body) => {
    let uid = doc.uid
    let there = held.get(uid)
    if (there && there.kind !== doc.kind) {
      uid = derivedUid(doc.kind, uid)
      there = held.get(uid)
    }
    const key = only(doc.kind, doc.day, doc.body)
    const single = (!there || there.deleted_at) && key ? singles.get(key) : undefined
    if (single) {
      if (doc.kind === 'exercise') alias.set(doc.uid, single.uid)
      // Deleted here and another is in its place: that one stands.
      if (there) return
      there = single
      uid = single.uid
    }
    const gone = there ? !!there.deleted_at : await wasRetired(tx, uid, doc.body)
    if (gone && !bringBackDeleted) return
    // The file's settings only for a phone with nothing logged, where what is held are the answers
    // of a first run. As a server's restore.
    if (doc.kind === 'settings') {
      if (!empty) return
    } else if (there && !there.deleted_at && !later(doc, there)) return
    // The file's numbers are another phone's: what is here keeps its own, the rest gets new ones.
    const here = there && !there.deleted_at ? there.body : null
    const zone = doc.kind === 'settings' && doc.body.timezone ? { timezone: doc.body.timezone } : {}
    const body = prepare({ ...zone, ...numbered(doc.kind, unnumbered(doc.kind, JSON.parse(JSON.stringify(doc.body))), here, () => tx.nextNumber()) })
    note(await tx.put({
      kind: doc.kind, uid, day: doc.day, at: doc.at, body,
      edited_at: doc.edited_at ?? doc.made ?? file.exportedAt ?? now,
    }))
  }

  const of = (kind: Kind) => file.docs.filter((d) => d.kind === kind)

  for (const doc of of('exercise')) await write(doc)
  for (const doc of of('tracking')) await write({ ...doc, body: { ...doc.body, exercise: exercise(doc.body.exercise) } })

  for (const doc of of('program')) {
    await write(doc, (body) => {
      for (const day of [...body.days, ...body.removed_days]) {
        for (const row of [...day.exercises, ...day.removed]) row.exercise = exercise(row.exercise)
      }
      return body
    })
  }

  for (const doc of of('workout')) {
    await write(doc, (body) => {
      for (const block of body.exercises) block.exercise = exercise(block.exercise)
      return linked(body, held.get(body.program_uid))
    })
  }

  // A program brought back takes its days back to the workouts its deletion took them from.
  const revived = new Set(before.filter((d) => d.kind === 'program' && d.deleted_at).map((d) => d.uid))
  for (const doc of of('workout')) {
    const there = held.get(doc.uid)
    const uid = doc.body.program_uid
    // A day removed from the program itself (program_day_dropped) stays removed.
    if (there?.body?.program_day_dropped) continue
    if (!revived.has(uid) || !there || there.deleted_at || there.kind !== 'workout' || there.body.program_day_uid) continue
    const program = held.get(uid)
    if (!program || program.deleted_at) continue
    const day = [...program.body.days, ...program.body.removed_days].find((d: any) => d.uid === doc.body.program_day_uid)
    if (!day) continue
    note(await tx.put({
      kind: 'workout', uid: there.uid, day: there.day, at: there.at,
      body: { ...there.body, program_id: program.n, program_uid: uid, program_day_id: day.id, program_day_uid: day.uid },
    }))
  }

  const done = new Set<Kind>(['exercise', 'tracking', 'program', 'workout', 'settings'])
  for (const doc of file.docs.filter((d) => !done.has(d.kind))) await write(doc)

  for (const doc of of('settings')) await write(doc)
  // Someone with a history is not asked the first-run questions.
  if (file.docs.some((d) => d.kind === 'workout' || d.kind === 'program')) {
    const settings = [...held.values()].find((d) => d.kind === 'settings' && !d.deleted_at)
    if (!settings?.body.onboarded_at) {
      note(await tx.put({ kind: 'settings', uid: settings?.uid, body: { ...settings?.body, onboarded_at: now } }))
    }
  }

  for (const mark of file.deleted) await tx.bury(mark.kind, mark.uid, mark.deleted_at)
  // Ids retired where the file was made stay retired, but not one of a row that is here and live.
  await retire(tx, file.goneLogs.filter((id) => !held.get(id) || held.get(id)!.deleted_at))
  await retireProgramRows(tx, file.goneProgramRows)
}
