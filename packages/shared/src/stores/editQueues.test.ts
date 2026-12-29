import type { StorageAdapter } from '../storage'
import { EditError } from '../utils/edits'
import { createEditQueues, type EditQueue } from './editQueues'

// The queue of field changes: what the three reviews of it found that still applies.

type Doc = { name: string; names: Record<string, string> }
type Change = { t: string; row: string; patch: { name: string } }

const phone = () => {
  const kept = new Map<string, string>()
  const fail = { writes: false, reads: 0 }
  const storage: StorageAdapter = {
    get: async (k) => {
      if (fail.reads > 0) { fail.reads -= 1; throw new Error('read failed') }
      return kept.get(k) ?? null
    },
    set: async (k, v) => {
      if (fail.writes) throw new Error('QuotaExceededError')
      kept.set(k, v)
    },
    remove: async (k) => { kept.delete(k) },
  }
  return { kept, storage, fail }
}
const offline = () => { throw new Error('Network Error') }
const doc: Doc = { name: 'PPL', names: { a: 'A', b: 'B' } }
const tick = () => new Promise((r) => setTimeout(r, 5))
const set = (row: string, name: string): Change => ({ t: `row-${row}`, row, patch: { name } })
const me = { user_id: 1, server_url: 'https://one' }
const apply = (d: Doc, c: Change) => ({ ...d, names: { ...d.names, [c.row]: c.patch.name } })
const saved = async (d: Doc, c: Change) => apply(d, c)
const answers = (status: number, data?: unknown) => ({ response: { status, data } })
const refusal = answers(422, { error: 'name is required', code: 'REQUIRED' })

// One run of the app: what is kept on the phone outlives it.
function run(storage: StorageAdapter, send: (d: Doc, c: Change) => Promise<Doc>, who: typeof me | null = me) {
  const signed = { now: who }
  const queues = createEditQueues({
    storage,
    // As in a browser, where two of these share the storage.
    tabs: true,
    owner: () => signed.now,
    kinds: { program: { apply, send } },
  })
  const open = (id = 3) => queues.open<Doc, Change>('program', id, doc)!
  return { queues, signed, open }
}
const put = async (q: EditQueue<Doc, Change>, ...changes: Change[]) => {
  changes.forEach(q.push)
  await q.settled()
  await tick()
}
async function leftWaiting(storage: StorageAdapter) {
  const app = run(storage, async () => offline())
  await app.queues.hydrated
  await put(app.open(), set('a', 'one'), set('b', 'two'))
  return app
}

it('keeps what was not sent when the app is killed, and sends it once, in order', async () => {
  const { storage, kept } = phone()
  await leftWaiting(storage)
  const sent: string[] = []
  const next = run(storage, (d, c) => { sent.push(c.patch.name); return saved(d, c) })
  await next.queues.hydrated
  expect(next.queues.pending()).toBe(2)
  expect(next.queues.get<Doc, Change>('program', 3)!.state().view.names).toEqual({ a: 'one', b: 'two' })
  expect(await next.queues.flush()).toBe(true)
  await tick()
  expect(sent).toEqual(['one', 'two'])
  expect(kept.size).toBe(0)
})

it('sends only the later of two changes of one field while both wait', async () => {
  const { storage } = phone()
  const app = await leftWaiting(storage)
  await put(app.queues.get<Doc, Change>('program', 3)!, set('a', 'three'))
  const sent: string[] = []
  const next = run(storage, (d, c) => { sent.push(c.patch.name); return saved(d, c) })
  await next.queues.flush()
  expect(sent).toEqual(['two', 'three'])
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
  await next.queues.flush()
  expect(sent).toHaveLength(2)
})

it('does not send the next change once the one before it was answered under another session', async () => {
  const { storage } = phone()
  const calls: string[] = []
  const app = run(storage, async (d, c) => { calls.push(c.patch.name); app.signed.now = { user_id: 2, server_url: 'https://one' }; return saved(d, c) })
  await app.queues.hydrated
  const q = app.open()
  await put(q, set('a', 'one'), set('b', 'two'))
  expect(calls).toEqual(['one'])
  expect(q.state().pending).toBe(1)
})

it.each([
  ['an expired session', answers(401, { error: 'token expired', code: 'INVALID_TOKEN' })],
  ["a restarting proxy's 404", answers(404, '404 page not found')],
  ['a 403 that is not ours', answers(403, { error: 'Forbidden' })],
  ['an ended plan', answers(402, { error: 'your plan has ended', code: 'PLAN_ENDED' })],
  ['a server that answers 500 for ever', answers(500, { error: 'boom', code: 'INTERNAL' })],
  ['no answer at all', new Error('Network Error')],
])('keeps every change through %s, until they are discarded', async (_name, err) => {
  const { storage, kept } = phone()
  const app = run(storage, async () => { throw err })
  await app.queues.hydrated
  const q = app.open()
  await put(q, set('a', 'one'), set('b', 'two'))
  for (let i = 0; i < 3; i++) await app.queues.flush()
  expect(q.state()).toMatchObject({ pending: 2, waiting: true, failure: null })
  q.discard()
  await tick()
  expect(q.state()).toMatchObject({ pending: 0, waiting: false, view: doc })
  expect(kept.size).toBe(0)
})

it('drops only what our own server refuses, and says so until it is closed or changed again', async () => {
  const { storage } = phone()
  let no = true
  const app = run(storage, async (d, c) => { if (no && c.row === 'a') throw refusal; return saved(d, c) })
  await app.queues.hydrated
  const q = app.open()
  await put(q, set('a', 'one'), set('b', 'two'))
  expect(q.state().view.names).toEqual({ a: 'A', b: 'two' })
  expect(q.state().failure).toMatchObject({ response: refusal.response })
  expect(app.queues.refused()).toMatchObject([{ kind: 'program', id: 3, name: 'PPL' }])
  q.adopt({ ...q.state().confirmed, name: 'Upper' })
  expect(app.queues.refused()[0].name).toBe('Upper')
  no = false
  await put(q, set('a', 'again'))
  expect(app.queues.refused()).toEqual([])
})

it('removes the queue of a program that is gone, and says so', async () => {
  const { storage } = phone()
  await leftWaiting(storage)
  const next = run(storage, async () => { throw answers(404, { error: 'program not found', code: 'PROGRAM_NOT_FOUND' }) })
  await next.queues.flush()
  expect(next.queues.pending()).toBe(0)
  expect(next.queues.refused()).toMatchObject([{ failure: { edit: 'deleted' } }])
})

it('clears an account’s changes with the account', async () => {
  const { storage, kept } = phone()
  const app = await leftWaiting(storage)
  await app.queues.removeForUser(me)
  expect(app.queues.pending()).toBe(0)
  expect(kept.size).toBe(0)
})

it('keeps the changes of the same id somewhere else', async () => {
  const { storage, kept } = phone()
  const app = await leftWaiting(storage)
  await app.queues.removeForUser({ user_id: me.user_id, server_url: 'phone' })
  expect(app.queues.pending()).toBe(2)
  expect(kept.size).toBe(1)
})

it.each([['fails', answers(500)], ['is refused', refusal]])('leaves nothing behind a discarded change that then %s', async (_name, err) => {
  let release!: () => void
  const app = run(phone().storage, () => new Promise((_resolve, reject) => { release = () => reject(err) }))
  await app.queues.hydrated
  const q = app.open()
  q.push(set('a', 'one'))
  await tick()
  q.discard()
  release()
  await q.settled()
  expect(q.state()).toMatchObject({ pending: 0, waiting: false, failure: null })
})

describe('two tabs', () => {
  it('neither erases what the other keeps', async () => {
    const { storage } = phone()
    const a = run(storage, async () => offline())
    const b = run(storage, async () => offline())
    await Promise.all([a.queues.hydrated, b.queues.hydrated])
    await put(a.open(3), set('a', 'one'))
    await put(b.open(4), set('b', 'two'))
    const next = run(storage, saved)
    await next.queues.hydrated
    expect(next.queues.pending()).toBe(2)
  })

  it('does not send again, later, what the other has already sent', async () => {
    const { storage } = phone()
    await leftWaiting(storage)
    const server: string[] = []
    const send = (d: Doc, c: Change) => { server.push(c.patch.name); return saved(d, c) }
    const a = run(storage, send)
    const b = run(storage, send)
    await Promise.all([a.queues.hydrated, b.queues.hydrated])
    await a.queues.flush()
    await put(a.queues.get<Doc, Change>('program', 3)!, set('a', 'newer'))
    await b.queues.flush()
    expect(server).toEqual(['one', 'two', 'newer'])
  })

  it('sends what was already kept before what was typed since', async () => {
    const { storage } = phone()
    const server: string[] = []
    let up = false
    const send = async (d: Doc, c: Change) => { if (!up) offline(); server.push(c.patch.name); return saved(d, c) }
    const a = run(storage, send)
    const b = run(storage, send)
    await Promise.all([a.queues.hydrated, b.queues.hydrated])
    const newer = b.open()
    await put(a.open(), set('a', 'older'))
    up = true
    await put(newer, set('b', 'newer'))
    expect(server).toEqual(['older', 'newer'])
  })
})

describe('storage that fails', () => {
  it('says the change is not kept when the phone will not store it', async () => {
    const { storage, fail } = phone()
    const app = run(storage, async () => offline())
    await app.queues.hydrated
    fail.writes = true
    const q = app.open()
    await put(q, set('a', 'one'))
    expect(q.state()).toMatchObject({ unsaved: true, pending: 1 })
    fail.writes = false
    await put(q, set('b', 'two'))
    expect(q.state().unsaved).toBe(false)
  })

  it('drops nothing when a read of the storage fails', async () => {
    const { storage, fail, kept } = phone()
    const app = await leftWaiting(storage)
    const q = app.queues.get<Doc, Change>('program', 3)!
    fail.reads = 1
    await put(q, set('c', 'three'))
    expect(q.state().pending).toBe(3)
    expect([...kept.values()][0]).toContain('one')
    await app.queues.flush()
    await tick()
    expect(q.state().pending).toBe(3)
  })

  it.each([
    ['not JSON', '{{{'],
    ['another version', '{"version":99,"queues":[{}]}'],
    ['a list from before', '[null]'],
    ['bad entries', JSON.stringify({ version: 2, queues: [null, 5, { kind: 'program', id: 9, user_id: 1, server_url: 'https://one', changes: [null] }, { kind: 'gone', id: 1 }] })],
    ['a change of an unknown shape', JSON.stringify({ version: 2, queues: [{ kind: 'program', id: 3, user_id: 1, server_url: 'https://one', doc, changes: [{ id: 'x', change: 7 }, null] }] })],
  ])('starts over %s', async (_name, raw) => {
    const { storage, kept } = phone()
    kept.set('lyftr_edit_queue', raw)
    const app = run(storage, saved)
    await app.queues.hydrated
    expect(app.queues.pending()).toBe(0)
    expect(app.queues.refused()).toEqual([])
  })

  it('keeps the good entry beside a bad one', async () => {
    const { storage, kept } = phone()
    await leftWaiting(storage)
    const held = JSON.parse(kept.get('lyftr_edit_queue')!)
    held.queues.unshift(null)
    kept.set('lyftr_edit_queue', JSON.stringify(held))
    const app = run(storage, saved)
    await app.queues.hydrated
    expect(app.queues.pending()).toBe(2)
  })
})

it('never lets an older read replace a newer document', async () => {
  const app = run(phone().storage, saved)
  await app.queues.hydrated
  const q = app.open()
  const since = q.state().version
  q.adopt({ name: 'PPL', names: { a: 'A', b: 'B', c: 'added' } }, since)
  q.adopt(doc, since)
  expect(q.state().view.names).toHaveProperty('c')
})

it('keeps a doubtful change for the next run, until the document is read', async () => {
  const { storage } = phone()
  const app = run(storage, saved)
  await app.queues.hydrated
  app.open().say({ edit: 'unsure' })
  await tick()
  const next = run(storage, saved)
  await next.queues.hydrated
  const q = next.queues.get<Doc, Change>('program', 3)!
  expect(q.state().unsure).toBe(true)
  expect(next.queues.refused()).toMatchObject([{ failure: { edit: 'unsure' } }])
  q.dismiss()
  expect(q.state().unsure).toBe(true)
  q.adopt(doc)
  expect(q.state()).toMatchObject({ unsure: false, failure: { edit: 'checked' } })
})

it('sends the changes that go together as one request', async () => {
  const sent: number[] = []
  const queues = createEditQueues({
    storage: phone().storage,
    owner: () => me,
    kinds: { program: { apply, together: (a: Change, b: Change) => a.row !== 'x' && b.row !== 'x', send: async (d: Doc, c: Change, more: Change[]) => { sent.push(1 + more.length); return [c, ...more].reduce(apply, d) } } },
  })
  await queues.hydrated
  const q = queues.open<Doc, Change>('program', 3, doc)!
  await put(q, set('a', 'one'), set('b', 'two'), set('x', 'apart'))
  expect(sent).toEqual([2, 1])
  expect(q.state().pending).toBe(0)
})

it('still says a kept change was refused after a later one has gone well', async () => {
  const { storage } = phone()
  const q = run(storage, async () => { throw refusal }).open()
  await put(q, set('a', 'one'))
  q.say(null)
  expect(q.state().failure).toMatchObject({ response: refusal.response })
  q.dismiss()
  expect(q.state().failure).toBeNull()
  // What a change of its own said goes with the next one that ends well.
  q.say({ edit: 'signal' })
  q.say(null)
  expect(q.state().failure).toBeNull()
})

it('shows what was saved of changes that went out together when one of them was lost', async () => {
  const { storage } = phone()
  const lost = set('b', 'two')
  const q = run(storage, async (d, c) => { throw new EditError('row', { doc: apply(d, c), lost }) }).open()
  await put(q, set('a', 'one'))
  expect(q.state()).toMatchObject({ view: { names: { a: 'one', b: 'B' } }, failure: { edit: 'row' } })
  // It is the lost one that is answered by changing it again, not the one that was saved.
  q.say(null)
  expect(q.state().failure).toEqual({ edit: 'row' })
})
