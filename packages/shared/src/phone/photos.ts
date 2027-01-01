// The photos of a person's own exercises (docs/guides/sync.md, "Photos"). Which exercise has which
// photo is a document of its own (kind 'photo'), so an older app, which writes an exercise anew when it
// is edited, keeps it. The picture is a file, never in the database: it is shown from here, goes up once
// its document is there, and comes down when a screen asks for it.
import './marker'
import { phoneError, type PhonePhotos, type PhotoRemote, type PhotoSize } from '../backend'
import { uuidV4 } from '../utils/uuid'
import { derivedUid } from './backupFile'
import type { Store, Reader, Writer } from './store'
import { syncEpoch } from './sync'

/** Where the pictures lie. The app's side is apps/app/src/phone/photoFiles.ts. */
export interface PhotoFiles {
  /** Keeps a picture the person chose, in both sizes. */
  add(id: string, file: unknown): Promise<void>
  /** Keeps one that came from the account. */
  keep(id: string, size: PhotoSize, data: Blob): Promise<void>
  /** An address an image can be shown from; null when it is not here. */
  find(id: string, size: PhotoSize): Promise<string | null>
  /** What a form sends. */
  part(id: string): unknown
  remove(id: string): Promise<void>
  ids(): Promise<string[]>
  clear(): Promise<void>
}

export interface PhotoDoc { exercise: string; photo_id: string }

/** One photo an exercise: every phone gives its document the same uid, so the later edit stands. */
export const photoUid = (exercise: string) => derivedUid('photo', exercise)

// The id names a file here and on the server, so one out of a foreign file or from another phone is looked at.
const photoDocs = async (tx: Reader) => (await tx.list<PhotoDoc>('photo')).filter(({ body }) =>
  typeof body.exercise === 'string' && typeof body.photo_id === 'string' && /^[0-9a-f]{32}$/.test(body.photo_id))

/** The photo of each exercise, by the exercise's lasting id. */
export const photosOf = async (tx: Reader): Promise<Map<string, string>> =>
  new Map((await photoDocs(tx)).map((d) => [d.body.exercise, d.body.photo_id]))

const WAITING = 1
/** The picture itself will not do. */
const REFUSED = 2
/** The account had no room for it. */
const FULL = 3
type Waits = typeof WAITING | typeof REFUSED | typeof FULL

interface Kept {
  /** Photos made here that the account has not got. */
  up: Record<string, Waits>
  /** The photos the documents named, and the run of the account's log, when the account was last tidied. */
  seen?: string
  epoch?: string
  /** One went up, or may have, since then. */
  dirty?: boolean
}
const KEY = 'photos'
const kept = async (tx: Reader): Promise<Kept> => JSON.parse((await tx.meta(KEY)) ?? '{"up":{}}')
const change = async (tx: Writer, fn: (state: Kept) => void) => {
  const state = await kept(tx)
  fn(state)
  await tx.setMeta(KEY, JSON.stringify(state))
}

/** A new photo for an exercise, in the write that names it. */
export async function attach(tx: Writer, exercise: string, photo_id: string): Promise<void> {
  await tx.put<PhotoDoc>({ kind: 'photo', uid: photoUid(exercise), body: { exercise, photo_id } })
  await change(tx, (state) => { state.up[photo_id] = WAITING })
}

/** The server's word on this one photo, which sending it again does not change. */
const refusal = (error: any) => ({ PHOTO_INVALID: REFUSED, PHOTO_TOO_LARGE: REFUSED, PHOTO_LIMIT: FULL } as const)[error?.response?.data?.code as string]

export interface PhotoBox extends PhonePhotos {
  newId(): string
  files: PhotoFiles | null
  /** Runs `write` with the files of a new photo in place; they go again when it is refused. */
  adding<T>(id: string, file: unknown, write: () => Promise<T>): Promise<T>
  show(id: string, size: PhotoSize): Promise<string>
  clear(): Promise<void>
}

export function photoBox(store: Pick<Store, 'read' | 'write'>, files: PhotoFiles | null): PhotoBox {
  let on = false
  let remote: PhotoRemote | null = null
  // Counts the clearings: what was on its way before one is not kept after it.
  let life = 0
  const busy = new Set<string>()
  const coming = new Map<string, Promise<string>>()

  /** What the documents name now: each photo, and whether its document is on the server. */
  const look = () => store.read(async (tx) => {
    const named = new Map<string, boolean>()
    for (const doc of await photoDocs(tx)) {
      // An exercise deleted for good takes its photo along. One not here yet is only on its way.
      if ((await tx.get(doc.body.exercise, { deleted: true }))?.deleted_at) continue
      named.set(doc.body.photo_id, (await tx.takenAt(doc.uid)) === doc.edited_at)
    }
    const settled = ![...named.values()].includes(false) && !(await tx.unsent(1, 'photo')).length && !(await tx.unsent(1, 'exercise')).length
    return { named, settled, state: await kept(tx), epoch: await syncEpoch(tx) }
  })

  const note = (fn: (state: Kept) => void) => store.write((tx) => change(tx, fn))

  /** Sends what waits. Answers what kept one from going, which is not thrown yet. */
  const send = async (to: PhotoRemote, pressed: boolean): Promise<{ error: unknown } | null> => {
    const { named, state } = await look()
    for (const [id, how] of Object.entries(state.up)) {
      if (how !== WAITING && !pressed && named.has(id)) continue
      // Removed or replaced before it went, or its file is gone. It may be there all the same, when an
      // answer got lost.
      if (!named.has(id) || !(await files!.find(id, 'full'))) {
        await note((s) => { delete s.up[id]; s.dirty = true })
        continue
      }
      if (!named.get(id)) continue
      try {
        await to.send(id, files!.part(id))
        // To be looked at after: removed before that, no document would tell that it is there.
        await note((s) => { delete s.up[id]; s.dirty = true })
      } catch (error) {
        const why = refusal(error)
        if (!why) return { error }
        await note((s) => { if (s.up[id]) s.up[id] = why })
      }
    }
    return null
  }

  // A file goes up only after its document, so all that is listed has its document in a visit made
  // after the list. What no document names then is nobody's. Whoever makes the visit rejects when it did
  // not take and bring everything.
  const tidy = async (to: PhotoRemote, visit: () => Promise<void>): Promise<boolean> => {
    const before = await look()
    const names = (named: Map<string, boolean>) => [...named.keys()].sort().join()
    if (!before.state.dirty && before.state.seen === names(before.named) && before.state.epoch === before.epoch) return false
    const there = new Set(await to.list())
    await visit()
    const { named, state, epoch, settled } = await look()
    // Changed here since: the others still name the photo that gave way. The visit of that edit comes back here.
    if (!settled) return false
    const gone = [...there].filter((id) => !named.has(id))
    for (const id of gone) await to.remove(id)
    const again: string[] = []
    for (const id of named.keys()) {
      // There is room again for one the account was too full for.
      if (state.up[id] === FULL && gone.length) again.push(id)
      // The account was put back from a copy, or lost one: whoever has it sends it again.
      if (!there.has(id) && !state.up[id] && (await files!.find(id, 'full'))) again.push(id)
    }
    await note((s) => {
      for (const id of again) s.up[id] = WAITING
      s.seen = names(named)
      s.epoch = epoch
      s.dirty = false
    })
    return again.length > 0
  }

  // Files nothing names: replaced, removed, or added by an app that was stopped before it was written down.
  const sweep = async () => {
    const mine = life
    const ids = await files!.ids()
    const { named } = await look()
    for (const id of ids) if (mine === life && !named.has(id) && !busy.has(id)) await files!.remove(id)
  }

  return {
    files,
    newId: () => uuidV4().replace(/-/g, ''),
    allowed: () => on && !!files,
    allow: (yes) => { on = yes },
    connect: (to) => { remote = to },
    waiting: () => store.read(async (tx) => {
      const { up } = await kept(tx)
      const named = new Set((await photosOf(tx)).values())
      const all = Object.keys(up).filter((id) => named.has(id))
      // A service that takes no photos any more has nothing to wait for.
      const waiting = on ? all.filter((id) => up[id] === WAITING).length : 0
      return { waiting, refused: all.length - waiting }
    }),
    step: async (visit, pressed = false) => {
      const to = remote
      if (!to || !files) return
      const { named, state } = await look()
      // Nothing to do with a server that has no photos, for somebody who has none.
      if (!on && !named.size && !state.seen && !state.dirty) return
      let stopped = on ? await send(to, pressed) : null
      try {
        if ((await tidy(to, visit)) && on && !stopped) stopped = await send(to, pressed)
      } catch (error) {
        // An older server, or one that was put back to one.
        if (on || (error as any)?.response?.status !== 404) stopped ??= { error }
      }
      await sweep()
      if (stopped) throw stopped.error
    },
    adding: async (id, file, write) => {
      busy.add(id)
      try {
        await files!.add(id, file)
        return await write()
      } catch (error) {
        // Without an answer of the store's the write may still land, and then it needs its file.
        const { status } = (error as any)?.response ?? {}
        if (status && status < 500) await files!.remove(id).catch(() => {})
        throw error
      } finally {
        busy.delete(id)
      }
    },
    show: async (id, size) => {
      const mine = life
      const here = await files?.find(id, size)
      if (here) return here
      const key = `${id} ${size}`
      const held = coming.get(key)
      if (held) return held
      const from = remote
      if (!files || !from || mine !== life) throw phoneError(404, 'PHOTO_NOT_FOUND')
      const come = (async () => {
        const data = await from.get(id, size)
        if (mine !== life) throw phoneError(404, 'PHOTO_NOT_FOUND')
        busy.add(id)
        try {
          await files.keep(id, size, data)
          if (mine !== life) { await files.remove(id); throw phoneError(404, 'PHOTO_NOT_FOUND') }
          const at = await files.find(id, size)
          if (!at) throw phoneError(500, 'INTERNAL_ERROR')
          return at
        } finally { busy.delete(id) }
      })().finally(() => { coming.delete(key) })
      coming.set(key, come)
      return come
    },
    clear: async () => { life++; await files?.clear() },
  }
}
