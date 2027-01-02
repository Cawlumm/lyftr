import type { GoalState } from '../pro/goals/next'
import { docsOf, keptOf, QUIET, type SyncedGoals } from '../pro/goals/kept'
import { createPhone } from './client'
import { catalogue } from './testing/catalogue'
import { nodeSource } from './testing/nodeDriver'
import { syncServer } from './testing/syncServer'
import { tempDir } from './testing/temp'

const temp = tempDir()
let made = 0
const phoneAt = async (clock: { at: number }) => {
  const phone = createPhone({ source: nodeSource(temp(`k${++made}.db`)), catalogue: () => catalogue, version: '1', now: () => new Date(clock.at) })
  await phone.start()
  return { sync: phone.sync, backup: phone.backup, kept: phone.backend({ onHistoryChanged: () => {} }).keptAPI, clock }
}
type Phone = Awaited<ReturnType<typeof phoneAt>>
type Server = ReturnType<typeof syncServer>
const visit = (p: Phone, server: Server) => { p.clock.at += 1000; return p.sync.run('me', server.send) }

const goal = (more: Partial<GoalState>): SyncedGoals => ({
  current: 'pushups', why: null, days: null, aim: null, freeTold: false, worn: [], showGear: true, closer: null, stayed: null,
  states: { pushups: { goal: 'pushups', began: '2026-03-01', start: 2, moves: [], sessions: [], ...more } }, planned: {}, told: [], exercises: {}, uids: {}, won: { gear: [], plates: [], reached: [] },
})
const stored = async (p: Phone) => keptOf(await p.kept.list('goal')).kept.states!.pushups!

it('two offline phones each finish a session and neither loses it, one clock a day wrong', async () => {
  const server = syncServer()
  const a = await phoneAt({ at: Date.parse('2026-03-02T10:00:00.000Z') })
  const b = await phoneAt({ at: Date.parse('2026-03-03T10:00:00.000Z') })
  await a.kept.put(docsOf(goal({ sessions: [{ started_at: '2026-03-02T10:00:00.000Z', step: 2 }] })))
  await b.kept.put(docsOf(goal({ sessions: [{ started_at: '2026-03-03T10:00:30.000Z', step: 2 }] })))
  for (const p of [a, b, a, b]) await visit(p, server)
  for (const p of [a, b]) {
    expect((await stored(p)).sessions!.map((s) => s.started_at)).toEqual(['2026-03-02T10:00:00.000Z', '2026-03-03T10:00:30.000Z'])
  }
})

it('a quiet write never stands over what the account has', async () => {
  const a = await phoneAt({ at: Date.parse('2026-03-02T10:00:00.000Z') })
  await a.kept.put(docsOf(goal({ row: true })))
  await a.kept.put(docsOf(goal({ row: false })).map((d) => ({ ...d, edited_at: QUIET })))
  expect((await stored(a)).row).toBe(true)
})

it('says what another kind holds is not a goal', async () => {
  const a = await phoneAt({ at: Date.parse('2026-03-02T10:00:00.000Z') })
  await a.kept.put([{ uid: 'change-1', kind: 'week_change', day: '2026-03-02', body: { to: 'x' } }])
  expect(await a.kept.list('goal')).toEqual([])
  expect((await a.kept.list('week_change'))[0]).toMatchObject({ uid: 'change-1', body: { to: 'x' } })
})

it('goes into a backup file and comes back out of it', async () => {
  const a = await phoneAt({ at: Date.parse('2026-03-02T10:00:00.000Z') })
  await a.kept.put(docsOf(goal({ sessions: [{ started_at: '2026-03-02T10:00:00.000Z', step: 2 }] })))
  const b = await phoneAt({ at: Date.parse('2026-03-05T10:00:00.000Z') })
  await b.backup.load(await b.backup.read(await a.backup.write()))
  expect((await stored(b)).sessions).toHaveLength(1)
})

it('keeps the time a write was made, so that a slow one does not stand over a later one', async () => {
  const a = await phoneAt({ at: Date.parse('2026-03-02T12:00:00.000Z') })
  const at = (row: boolean, edited_at: string) => docsOf(goal({ row })).map((d) => ({ ...d, edited_at }))
  await a.kept.put(at(true, '2026-03-02T10:00:01.000Z'))
  expect((await a.kept.list('goal')).find((d) => d.uid === 'goal-pushups-f-row')!.edited_at).toBe('2026-03-02T10:00:01.000Z')
  expect(await a.kept.put(at(false, '2026-03-02T10:00:00.000Z'))).toMatchObject({ ignored: ['goal-pushups-f-row'] })
  expect((await stored(a)).row).toBe(true)
})

it('leaves a goal of a later app untouched: in the sync, in a backup, and beside its own', async () => {
  const server = syncServer()
  const [a, b, c] = [await phoneAt({ at: Date.parse('2026-03-02T10:00:00.000Z') }), await phoneAt({ at: Date.parse('2026-03-03T10:00:00.000Z') }), await phoneAt({ at: Date.parse('2026-03-05T10:00:00.000Z') })]
  const later = [
    { uid: 'goal-squat-b-1', kind: 'goal' as const, day: null, body: { part: 'begin', goal: 'squat', began: '2026-03-01', start: 2, depth: { cm: 40 } } },
    { uid: 'goal-squat-x-1', kind: 'goal' as const, day: null, body: { part: 'photo', goal: 'squat', value: [1, { a: null }] } },
  ]
  const of = async (p: Phone) => (await p.kept.list('goal')).filter((d) => d.uid.includes('squat')).sort((x, y) => (x.uid < y.uid ? -1 : 1))
  await a.kept.put(later)
  const written = await of(a)
  expect(written).toMatchObject(later)
  await b.kept.put(docsOf(goal({ row: true })))
  for (const p of [a, b, a]) await visit(p, server)
  // This phone reads the account, works on its own goal, and sends that.
  await b.kept.put(docsOf(goal({ row: false })))
  for (const p of [b, a]) await visit(p, server)
  expect([await of(a), await of(b)]).toEqual([written, written])
  expect((await stored(a)).row).toBe(false)
  expect(Object.keys(keptOf(await b.kept.list('goal')).kept.states!)).toEqual(['pushups'])
  await c.backup.load(await c.backup.read(await b.backup.write()))
  expect((await of(c)).map((d) => d.body)).toEqual(later.map((d) => d.body))
})
