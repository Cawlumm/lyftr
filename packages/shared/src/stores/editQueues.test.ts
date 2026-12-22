import type { StorageAdapter } from '../storage'
import { createEditQueues } from './editQueues'

type Doc = { names: Record<string, string> }
type Change = { row: string; name: string }

const phone = () => {
  const kept = new Map<string, string>()
  const storage: StorageAdapter = {
    get: async (k) => kept.get(k) ?? null,
    set: async (k, v) => { kept.set(k, v) },
    remove: async (k) => { kept.delete(k) },
  }
  return { kept, storage }
}
const offline = () => { throw new Error('Network Error') }
const doc: Doc = { names: { a: 'A', b: 'B' } }
const tick = () => new Promise((r) => setTimeout(r, 0))

// One run of the app: what is kept on the phone outlives it.
function run(storage: StorageAdapter, send: (d: Doc, c: Change) => Promise<Doc>, who: { user_id: number; server_url: string } | null) {
  const signed = { now: who }
  const queues = createEditQueues({
    storage,
    owner: () => signed.now,
    kinds: { program: { apply: (d: Doc, c: Change) => ({ names: { ...d.names, [c.row]: c.name } }), send, same: (a: Change, b: Change) => a.row === b.row } },
  })
  return { queues, signed }
}
const me = { user_id: 1, server_url: 'https://one' }
const saved = async (d: Doc, c: Change) => ({ names: { ...d.names, [c.row]: c.name } })

async function leftWaiting(storage: StorageAdapter) {
  const { queues } = run(storage, async () => offline(), me)
  await queues.hydrated
  const q = queues.open<Doc, Change>('program', 3, doc, true)!
  q.push({ row: 'a', name: 'one' })
  q.push({ row: 'b', name: 'two' })
  await q.settled()
  await tick()
}

it('keeps what was not sent when the app is killed, and sends it in order in the next run', async () => {
  const { storage, kept } = phone()
  await leftWaiting(storage)
  const sent: string[] = []
  const next = run(storage, (d, c) => { sent.push(c.name); return saved(d, c) }, me)
  await next.queues.hydrated
  expect(next.queues.pending()).toBe(2)
  expect(next.queues.get<Doc, Change>('program', 3)!.state().view.names).toEqual({ a: 'one', b: 'two' })
  expect(await next.queues.flush()).toBe(true)
  await tick()
  expect(sent).toEqual(['one', 'two'])
  expect(kept.size).toBe(0)
})

it.each([
  ['another account', { user_id: 2, server_url: 'https://one' }],
  ['another server', { user_id: 1, server_url: 'https://two' }],
  ['nobody', null],
])('neither sends nor counts them for %s, and still has them for their own', async (_name, other) => {
  const { storage } = phone()
  await leftWaiting(storage)
  const sent: Change[] = []
  const next = run(storage, (d, c) => { sent.push(c); return saved(d, c) }, other)
  await next.queues.flush()
  expect(sent).toEqual([])
  expect(next.queues.pending()).toBe(0)
  next.signed.now = me
  expect(next.queues.pending()).toBe(2)
  await next.queues.flush()
  expect(sent).toHaveLength(2)
})

it('stops at a change of session in the middle, and takes its 401 as no answer', async () => {
  const { storage } = phone()
  const calls: string[] = []
  let signed: { now: typeof me | null }
  const app = run(storage, async (d, c) => {
    calls.push(c.name)
    signed.now = null
    throw { response: { status: 401 } }
  }, me)
  signed = app.signed as never
  await app.queues.hydrated
  const q = app.queues.open<Doc, Change>('program', 3, doc, true)!
  q.push({ row: 'a', name: 'one' })
  q.push({ row: 'b', name: 'two' })
  await q.settled()
  expect(calls).toEqual(['one'])
  expect(q.state()).toMatchObject({ pending: 2, waiting: true, failure: null })
})

it('keeps a refusal met with no page open, such as an exercise deleted meanwhile', async () => {
  const { storage } = phone()
  await leftWaiting(storage)
  const gone = { response: { status: 404, data: { code: 'EXERCISE_NOT_FOUND' } } }
  const next = run(storage, async (d, c) => { if (c.row === 'a') throw gone; return saved(d, c) }, me)
  await next.queues.flush()
  await tick()
  const third = run(storage, saved, me)
  await third.queues.hydrated
  const state = third.queues.get<Doc, Change>('program', 3)!.state()
  expect(state.failure).toEqual(gone)
  expect(state.pending).toBe(0)
  expect(state.view.names).toEqual({ a: 'A', b: 'two' })
})

it('does not send the next change once the one before it was answered under another session', async () => {
  const { storage } = phone()
  const calls: string[] = []
  const app = run(storage, async (d, c) => { calls.push(c.name); app.signed.now = { user_id: 2, server_url: 'https://one' }; return saved(d, c) }, me)
  await app.queues.hydrated
  const q = app.queues.open<Doc, Change>('program', 3, doc, true)!
  q.push({ row: 'a', name: 'one' })
  q.push({ row: 'b', name: 'two' })
  await q.settled()
  expect(calls).toEqual(['one'])
  expect(q.state().pending).toBe(1)
})
