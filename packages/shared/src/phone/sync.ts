// Keeps this phone in step with the others of the same account (docs/guides/sync.md): sends what
// changed here, takes what is new, one request a visit. It knows no address and no sign-in: `send` is
// the request, and `account` whose it is.
import './marker'
import type { PhoneSync, SyncAnswer, SyncDoc, SyncRequest, SyncResult, SyncState, SyncTrouble } from '../backend'
import type { Reader, Store, Writer } from './store'
import { justAfter, UNSENT } from './store'
import { receive } from './syncMerge'
import { bytesOf, textOf, toSync } from './syncText'

/** The phone holds what belongs to another account. Nothing was sent. */
export class OtherAccountError extends Error {
  constructor() { super("the phone's data belongs to another account"); this.name = 'OtherAccountError' }
}

interface Kept {
  account: string
  epoch: string
  seq: number
  more: boolean
  at: string | null
  /** What the server refused everything for, and when. */
  trouble?: SyncTrouble
  since?: string
}
const KEY = 'sync'
const PERSON = 'account'
const kept = async (tx: Reader): Promise<Kept | null> => JSON.parse((await tx.meta(KEY)) ?? 'null')

/** The run of the account's log this phone is in step with, '' before the first visit. */
export const syncEpoch = async (tx: Reader): Promise<string> => (await kept(tx))?.epoch ?? ''

// The server's limits (docs/guides/sync.md), with room for what is around the documents.
const LOT_BYTES = 800 * 1024
const DOCUMENT_BYTES = 128 * 1024
const LOT_ROWS = 2000
/** A clock this far behind a document's moment is one that has been put right since. */
const PUT_RIGHT_MS = 24 * 60 * 60 * 1000
/** A server that would not store is not sent the same again before this, unless the person asks. */
const HOLD_MS = 6 * 60 * 60 * 1000

// The same lot has the same id, so one whose answer never came is known to the server when it is
// sent again, and one changed meanwhile is another. Two words of 53 bits (cyrb53).
function pushId(texts: readonly string[]): string {
  const word = (seed: number) => {
    let a = 0xdeadbeef ^ seed
    let b = 0x41c6ce57 ^ seed
    for (const text of texts) {
      for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i)
        a = Math.imul(a ^ c, 2654435761)
        b = Math.imul(b ^ c, 1597334677)
      }
      a = Math.imul(a ^ 0x1f, 2654435761)
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
  }
  return `${word(1)}-${word(2)}`
}

export const syncState = async (tx: Reader): Promise<SyncState> => {
  const state = await kept(tx)
  return { account: state?.account ?? null, partial: !!state?.more && !state.at, at: state?.at ?? null, ...(await tx.countUnsent()) }
}

export function phoneSync(store: Pick<Store, 'read' | 'write'>, now: () => Date): Omit<PhoneSync, 'onEdited'> {
  /** What to ask next. Nothing is sent before all that is there has been taken. */
  const next = (account: string, takeOnly: boolean) => store.write(async (tx: Writer): Promise<{ request: SyncRequest; lot: SyncDoc[] }> => {
    const state = await kept(tx)
    if (state && state.account !== account) throw new OtherAccountError()
    const request = { epoch: state?.epoch ?? '', after: state?.seq ?? 0 }
    if (!state || state.more || takeOnly) return { request, lot: [] }
    const lot: SyncDoc[] = []
    const texts: string[] = []
    let size = 0
    for (const held of await tx.unsent(LOT_ROWS)) {
      const doc = toSync(held)
      const text = textOf(doc)
      const bytes = bytesOf(text)
      if (bytes > DOCUMENT_BYTES) { await tx.mark(doc.uid, doc.edited_at, UNSENT.refused); continue }
      if (size + bytes > LOT_BYTES) break
      size += bytes
      lot.push(doc)
      texts.push(text)
    }
    return { request: lot.length ? { ...request, push: pushId(texts), docs: lot } : request, lot }
  })

  /** Keeps an answer whole or not at all: the documents, what was taken of ours, and where we are. */
  const take = (account: string, answer: SyncAnswer | null, lot: SyncDoc[], trouble: Pick<Kept, 'trouble' | 'since'> | null) => store.write(async (tx) => {
    const state = await kept(tx)
    if (state && state.account !== account) throw new OtherAccountError()
    // The server was put back from a backup, or is another one: it may lack anything.
    if (answer && state?.epoch && state.epoch !== answer.epoch) await tx.unsendAll()
    for (const doc of lot) await tx.mark(doc.uid, doc.edited_at, UNSENT.taken)
    const changed = answer ? await receive(tx, answer.parcels.flat(), !state || (state.more && !state.at)) : new Set<string>()
    const more = answer?.more ?? false
    const { waiting } = await tx.countUnsent()
    const again = more || (waiting > 0 && !trouble)
    await tx.setMeta(KEY, JSON.stringify({
      account, more, ...trouble,
      epoch: answer?.epoch ?? state?.epoch ?? '',
      seq: answer?.seq ?? state?.seq ?? 0,
      at: more || waiting ? state?.at ?? null : now().toISOString(),
    } satisfies Kept))
    return { again, changed }
  })

  // Edits made while the date was far ahead, once it has been put right: no other phone can have
  // them, as the server took none.
  const putRight = (lot: SyncDoc[]) => store.write(async (tx) => {
    const limit = new Date(now().getTime() + PUT_RIGHT_MS).toISOString()
    const ahead = lot.filter((d) => d.edited_at > limit)
    for (const doc of ahead) {
      const held = await tx.get<unknown>(doc.uid, { deleted: true })
      if (!held || held.edited_at !== doc.edited_at) continue
      // Other phones may have an earlier version, itself dated ahead.
      const taken = await tx.takenAt(doc.uid)
      const at = [now().toISOString(), ...(taken ? [justAfter(taken)] : [])].sort().pop()!
      await tx.place({ ...held, edited_at: at, deleted_at: held.deleted_at && at }, UNSENT.waiting)
    }
    return ahead.length > 0
  })

  // A moment later than now is a clock put back since, which may have been the trouble.
  const held = async (tx: Reader): Promise<Pick<Kept, 'trouble' | 'since'> | null> => {
    const state = await kept(tx)
    const age = state?.since ? now().getTime() - Date.parse(state.since) : -1
    return state?.trouble && age >= 0 && age < HOLD_MS ? { trouble: state.trouble, since: state.since } : null
  }

  const run: PhoneSync['run'] = async (account, send, onReceived = () => {}, pressed = false): Promise<SyncResult> => {
    const all = new Set<string>()
    let trouble = pressed ? null : await store.read(held)
    const stop = (why: SyncTrouble) => { trouble = { trouble: why, since: now().toISOString() } }
    for (;;) {
      const { request, lot } = await next(account, trouble !== null)
      let answer: SyncAnswer | null
      try {
        answer = await send(request)
      } catch (error) {
        const { status, data } = (error as any)?.response ?? {}
        if (!lot.length) throw error
        const refused = lot.find((d) => d.uid === data?.params?.uid)
        if (data?.code === 'SYNC_CLOCK_AHEAD') {
          if (!(await putRight(lot))) stop('clock')
        } else if (refused && /^SYNC_DOCUMENT_/.test(data.code)) {
          await store.write((tx) => tx.mark(refused.uid, refused.edited_at, UNSENT.refused))
        } else if (status === 402 && data?.code) stop('lapsed')
        else if (data?.code === 'SYNC_ACCOUNT_FULL') stop('full')
        else throw error
        continue
      }
      const { again, changed } = await take(account, answer, lot, trouble)
      changed.forEach((kind) => all.add(kind))
      if (changed.size) onReceived(changed)
      // An answer that moves nothing on would be asked for without end.
      if (again && !lot.length && answer?.more && answer.epoch === request.epoch && answer.seq <= request.after) throw new Error('the server repeats itself')
      if (!again) return { changed: all, trouble: trouble?.trouble ?? null }
    }
  }

  return {
    run,
    state: () => store.read(syncState),
    person: () => store.read(async (tx) => JSON.parse((await tx.meta(PERSON)) ?? 'null')),
    setPerson: (person) => store.write((tx) => tx.setMeta(PERSON, JSON.stringify(person))),
    forget: () => store.write(async (tx) => {
      await tx.unsendAll()
      await tx.setMeta(KEY, 'null')
    }),
  }
}
