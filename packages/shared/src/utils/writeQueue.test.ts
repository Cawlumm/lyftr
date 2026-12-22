import { createWriteQueue } from './writeQueue'

interface Doc { name: string; note: string }
type Change = Partial<Doc>

const refusal = { response: { status: 422 } }
const silence = new Error('Network Error')

// A server whose answers are released by hand.
function server() {
  const calls: { change: Change; ok: () => void; fail: (err: unknown) => void }[] = []
  const send = (doc: Doc, change: Change) => new Promise<Doc>((resolve, reject) => {
    calls.push({ change, ok: () => resolve({ ...doc, ...change }), fail: reject })
  })
  return { calls, send }
}
const tick = () => new Promise((r) => setTimeout(r, 0))
const make = () => {
  const s = server()
  const q = createWriteQueue<Doc, Change>({ doc: { name: 'Push', note: '' }, apply: (d, c) => ({ ...d, ...c }), send: s.send })
  return { q, ...s }
}

it('shows two quick changes at once and sends them one after the other, the last word winning', async () => {
  const { q, calls } = make()
  q.push({ name: 'A' })
  q.push({ name: 'B' })
  expect(q.state().view.name).toBe('B')
  expect(calls).toHaveLength(1)
  calls[0].ok()
  await tick()
  // The first answer does not bring "A" back over the second change.
  expect(q.state().view.name).toBe('B')
  expect(calls[1].change).toEqual({ name: 'B' })
  calls[1].ok()
  await tick()
  expect(q.state()).toMatchObject({ pending: 0, view: { name: 'B' }, confirmed: { name: 'B' } })
})

it('puts a refused change back and keeps the one after it', async () => {
  const { q, calls } = make()
  q.push({ name: 'A' })
  q.push({ note: 'n' })
  calls[0].fail(refusal)
  await tick()
  expect(q.state().view).toEqual({ name: 'Push', note: 'n' })
  expect(q.state().failure).toBe(refusal)
  calls[1].ok()
  await tick()
  expect(q.state().confirmed).toEqual({ name: 'Push', note: 'n' })
})

it('keeps changes in order when no answer comes, and sends them on retry', async () => {
  const { q, calls } = make()
  q.push({ name: 'A' })
  calls[0].fail(silence)
  await tick()
  q.push({ name: 'B' })
  expect(q.state()).toMatchObject({ waiting: true, pending: 2, view: { name: 'B' }, failure: null })
  expect(calls).toHaveLength(1)
  expect(await q.settled()).toBe(false)
  q.retry()
  calls[1].ok()
  await tick()
  calls[2].ok()
  await tick()
  expect(calls.map((c) => c.change.name)).toEqual(['A', 'A', 'B'])
  expect(q.state()).toMatchObject({ waiting: false, pending: 0, view: { name: 'B' } })
})

it('lays waiting changes over a fresh read, and ignores a read while one is on its way', async () => {
  const { q, calls } = make()
  q.push({ name: 'A' })
  q.adopt({ name: 'Server', note: 'x' })
  expect(q.state().confirmed.name).toBe('Push')
  calls[0].fail(silence)
  await tick()
  q.adopt({ name: 'Server', note: 'x' })
  expect(q.state().view).toEqual({ name: 'A', note: 'x' })
})

it('keeps a refusal through the changes that follow, until the same thing is changed or it is closed', async () => {
  const s = server()
  const q = createWriteQueue<Doc, Change>({ doc: { name: 'Push', note: '' }, apply: (d, c) => ({ ...d, ...c }), send: s.send, same: (a, b) => Object.keys(a)[0] === Object.keys(b)[0] })
  q.push({ name: 'A' })
  q.push({ note: 'n' })
  s.calls[0].fail(refusal)
  await tick()
  s.calls[1].ok()
  await tick()
  expect(q.state().failure).toBe(refusal)
  q.push({ note: 'm' })
  expect(q.state().failure).toBe(refusal)
  q.push({ name: 'B' })
  expect(q.state().failure).toBeNull()
})

it('leaves a read that something has happened since', async () => {
  const { q, calls } = make()
  const since = q.state().version
  q.push({ name: 'A' })
  calls[0].ok()
  await tick()
  q.adopt({ name: 'Push', note: '' }, since)
  expect(q.state().view.name).toBe('A')
})
