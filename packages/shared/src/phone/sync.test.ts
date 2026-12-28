import type { SyncDoc } from '../backend'
import { createPhone } from './client'
import type { SqlSource } from './driver'
import { Store, type Kind } from './store'
import { bytesOf, ordered, textOf, toSync } from './syncText'
import { catalogue } from './testing/catalogue'
import { nodeSource } from './testing/nodeDriver'
import { syncServer } from './testing/syncServer'
import { tempDir } from './testing/temp'

// Whole phones, through the calls the screens make, against a server that only keeps.
const temp = tempDir()
let made = 0
const clock = { at: Date.parse('2026-03-04T05:06:07.000Z') }
beforeEach(() => { clock.at = Date.parse('2026-03-04T05:06:07.000Z') })

const phoneAt = async (path = temp(`p${++made}.db`), wrap: (s: SqlSource) => SqlSource = (s) => s, list = catalogue) => {
  const phone = createPhone({ source: wrap(nodeSource(path)), catalogue: () => list, version: '1', now: () => new Date(clock.at) })
  await phone.start()
  const docs = async (): Promise<SyncDoc[]> => {
    const store = new Store(nodeSource(path))
    const all = (await store.read((tx) => tx.every())).map(toSync)
    await store.close()
    return all.sort((a, b) => (a.uid < b.uid ? -1 : 1))
  }
  return { path, phone, sync: phone.sync, api: phone.backend({ onHistoryChanged: () => {} }), docs }
}
type Phone = Awaited<ReturnType<typeof phoneAt>>
type Server = ReturnType<typeof syncServer>

const visit = (p: Phone, server: Server, account = 'me') => { clock.at += 1000; return p.sync.run(account, server.send) }
const same = async (...phones: Phone[]) => {
  const [first, ...rest] = await Promise.all(phones.map((p) => p.docs()))
  for (const docs of rest) expect(docs).toEqual(first)
  return first
}
const tick = () => { clock.at += 60_000 }

const push = {
  name: 'Push', days: [{ name: 'A', is_rest_day: false, exercises: [
    { exercise_id: 2, superset_group: 1, sets: [{ set_number: 1, target_reps: 8, target_weight: 50 }] },
    { exercise_id: 3, superset_group: 1, sets: [{ set_number: 1, target_reps: 8, target_weight: 20 }] },
  ] }],
}
const workout = (more: object = {}) => ({
  name: 'Monday', started_at: '2026-03-04T04:00:00.000Z', duration: 60,
  exercises: [{ exercise_id: 2, sets: [{ set_number: 1, reps: 8, weight: 50 }, { set_number: 2, reps: 7, weight: 50 }] }], ...more,
}) as any

/** A little of everything a person can make. */
async function filled(p: Phone) {
  await p.api.userAPI.updateSettings({ weight_unit: 'kg', display_name: 'Sam', onboarding_done: true })
  const mine = await p.api.exerciseAPI.create({ name: 'Wall Sit', muscle_group: 'quadriceps', equipment: 'body-only', category: 'strength', tracking_type: 'time' })
  await p.api.exerciseAPI.setTrackingType(1, 'reps')
  const program = await p.api.programAPI.create(push as any)
  await p.api.programAPI.removeExercise(program.id, program.days![0].id!, program.days![0].exercises![1].id!)
  await p.api.workoutAPI.create(workout({ program_id: program.id, program_day_id: program.days![0].id }))
  await p.api.workoutAPI.create(workout({ name: 'Mine', started_at: '2026-03-03T04:00:00.000Z', exercises: [{ exercise_id: mine.id, sets: [{ set_number: 1, duration: 60 }] }] }))
  await p.api.weightAPI.log({ weight: 180 })
  await p.api.foodAPI.log({ name: 'Rice', calories: 200, protein: 4, carbs: 44, fat: 1, meal: 'lunch', servings: 1 } as any)
  await p.api.savedFoodsAPI.create({ name: 'Toast "é" <b>', calories: 80 } as any)
  return program
}

it('a new phone gets everything, with numbers of its own and its links', async () => {
  const server = syncServer()
  const a = await phoneAt()
  await filled(a)
  await visit(a, server)
  const b = await phoneAt()
  // So that no number is the same by luck.
  for (let i = 0; i < 40; i++) await b.api.weightAPI.log({ weight: 100 + i })
  const [log] = await b.api.weightAPI.list()
  await b.api.weightAPI.delete(log.id)
  await visit(b, server)
  await visit(a, server)
  await same(a, b)

  const [program] = await b.api.programAPI.list()
  const [theirs] = await a.api.programAPI.list()
  expect(program.id).not.toBe(theirs.id)
  expect(program.days![0].exercises).toHaveLength(1)
  const done = (await b.api.workoutAPI.summaries()).find((w) => w.name === 'Monday')!
  expect(done).toMatchObject({ program_id: program.id, program_day_id: program.days![0].id })
  expect((await b.api.workoutAPI.list()).map((w) => w.exercises![0].exercise!.name)).toContain('Wall Sit')
  expect(await b.api.userAPI.getSettings()).toMatchObject({ weight_unit: 'kg', display_name: 'Sam', onboarded_at: expect.any(String) })
  // What was removed on one can be put back on the other, with all that went with it.
  const removed = (await b.docs()).find((d) => d.kind === 'program')!.body!.days[0].removed[0]
  expect(removed).toMatchObject({ uid: expect.any(String), sets: [{ target_reps: 8 }] })
  expect(removed).not.toHaveProperty('id')
})

it('what travels names no number of a phone, and is the same text again after a phone has kept it', async () => {
  const server = syncServer()
  const a = await phoneAt()
  await filled(a)
  await visit(a, server)
  const b = await phoneAt()
  await visit(b, server)
  const sent = server.requests.flatMap((r) => r.docs ?? [])
  const kept = new Map((await b.docs()).map((d) => [d.uid, textOf(d)]))
  for (const doc of sent) {
    if (doc.kind !== 'settings') expect(JSON.stringify(doc)).not.toMatch(/"(id|program_id|program_day_id)":/)
    expect(kept.get(doc.uid)).toBe(ordered(doc))
  }
  expect((await b.sync.state()).waiting).toBe(0)
})

it('a program that comes after its workout is linked when it comes, and lets go when it is deleted', async () => {
  const server = syncServer()
  const a = await phoneAt()
  const program = await filled(a)
  await visit(a, server)
  server.page = 1
  const parcel = server.requests.flatMap((r) => r.docs ?? [])
  const split = syncServer()
  split.page = 1
  for (const kind of ['workout', 'program']) {
    await split.send({ epoch: '', after: 0, push: kind, docs: parcel.filter((d) => d.kind === kind) })
  }
  const b = await phoneAt()
  await visit(b, split)
  const [mine] = await b.api.programAPI.list()
  const day = async (p: Phone) => (await p.api.workoutAPI.summaries()).find((w) => w.name === 'Monday')!
  expect((await day(b)).program_id).toBe(mine.id)

  const c = await phoneAt()
  await visit(c, server)
  tick()
  await a.api.programAPI.delete(program.id)
  await visit(a, server)
  await visit(c, server)
  expect(await c.api.programAPI.list()).toEqual([])
  expect(await day(c)).not.toHaveProperty('program_day_id')
  expect(await day(a)).not.toHaveProperty('program_day_id')
  await same(a, c)
})

it("a new phone takes the account's settings over the answers it was started with", async () => {
  const server = syncServer()
  const a = await phoneAt()
  await a.api.userAPI.updateSettings({ weight_unit: 'kg', display_name: 'Sam', onboarding_done: true })
  await visit(a, server)
  tick()
  const b = await phoneAt()
  await b.api.userAPI.updateSettings({ weight_unit: 'lbs', onboarding_done: true })
  await visit(b, server)
  await visit(a, server)
  for (const p of [a, b]) expect(await p.api.userAPI.getSettings()).toMatchObject({ weight_unit: 'kg', display_name: 'Sam' })
  // In step from then on: the later change stands, whoever makes it.
  tick()
  await b.api.userAPI.updateSettings({ weight_unit: 'lbs' })
  await visit(b, server)
  await visit(a, server)
  expect(await a.api.userAPI.getSettings()).toMatchObject({ weight_unit: 'lbs', display_name: 'Sam' })
  await same(a, b)
})

it('an edit takes a later moment than what it replaces, also when the clock went back', async () => {
  const server = syncServer()
  const [a, b] = [await phoneAt(), await phoneAt()]
  const log = await a.api.weightAPI.log({ weight: 180 })
  await visit(a, server)
  await visit(b, server)
  clock.at -= 3_600_000
  await b.api.weightAPI.update((await b.api.weightAPI.list())[0].id, { weight: 181, logged_on: log.logged_on } as any)
  await visit(b, server)
  await visit(a, server)
  expect((await a.api.weightAPI.list())[0].weight).toBe(181)
  await a.api.weightAPI.delete(log.id)
  await visit(a, server)
  await visit(b, server)
  expect(await b.api.weightAPI.list()).toEqual([])
  await same(a, b)
})

it('what another phone deleted does not come back from a save tried again here', async () => {
  const server = syncServer()
  const [a, b] = [await phoneAt(), await phoneAt()]
  const entry = { weight: 180, client_id: '11111111-1111-4111-8111-111111111111' }
  await a.api.weightAPI.log(entry)
  const made = await a.api.workoutAPI.create(workout({ client_id: '22222222-2222-4222-8222-222222222222' }))
  await visit(a, server)
  await visit(b, server)
  tick()
  await b.api.weightAPI.delete((await b.api.weightAPI.list())[0].id)
  await b.api.workoutAPI.delete((await b.api.workoutAPI.summaries())[0].id)
  await visit(b, server)
  await visit(a, server)
  await expect(a.api.weightAPI.log(entry)).rejects.toMatchObject({ response: { status: 410 } })
  await expect(a.api.workoutAPI.create(workout({ client_id: '22222222-2222-4222-8222-222222222222' }))).rejects.toMatchObject({ response: { status: 410 } })
  expect(made.id).toBeTruthy()
})

it('killed halfway: nothing of the answer stays, and the next visit brings all of it', async () => {
  const server = syncServer()
  const a = await phoneAt()
  await filled(a)
  await visit(a, server)
  let statements = 0
  let dieAt = Infinity
  const path = temp('killed.db')
  const b = await phoneAt(path, (source) => ({
    ...source,
    open: async () => {
      const db = await source.open()
      return { ...db, run: async (sql, params) => { if (++statements > dieAt) throw new Error('killed'); return db.run(sql, params) } }
    },
  }))
  const before = await b.docs()
  let kills = 0
  for (;;) {
    dieAt = statements + kills
    const whole = await visit(b, server).then(() => true, () => false)
    dieAt = Infinity
    if (whole) break
    kills++
    expect(await b.docs()).toEqual(before)
    expect((await b.sync.state()).at).toBeNull()
  }
  expect(kills).toBeGreaterThan(8)
  await same(a, b)
})

it('an answer that never came: the same lot is sent under the same id, a changed one under another', async () => {
  const server = syncServer()
  const a = await phoneAt()
  await visit(a, server)
  await a.api.weightAPI.log({ weight: 180 })
  const lose = async () => { await a.sync.run('me', async (r) => { await server.send(r); throw new Error('no signal') }).catch(() => {}) }
  await lose()
  await lose()
  tick()
  await a.api.weightAPI.update((await a.api.weightAPI.list())[0].id, { weight: 181 } as any)
  await visit(a, server)
  const ids = server.requests.filter((r) => r.push).map((r) => r.push)
  expect(ids[0]).toBe(ids[1])
  expect(ids[2]).not.toBe(ids[0])
  expect((await a.sync.state()).waiting).toBe(0)
})

it('an edit made while the request is on its way stays to be sent', async () => {
  const server = syncServer()
  const [a, b] = [await phoneAt(), await phoneAt()]
  const log = await a.api.weightAPI.log({ weight: 180 })
  await visit(a, server)
  tick()
  await a.api.weightAPI.update(log.id, { weight: 181 } as any)
  let first = true
  await a.sync.run('me', async (r) => {
    const answer = await server.send(r)
    if (first) { first = false; tick(); await a.api.weightAPI.update(log.id, { weight: 182 } as any) }
    return answer
  })
  await visit(b, server)
  expect((await b.api.weightAPI.list())[0].weight).toBe(182)
})

it('a long history goes in lots a server takes, and one document it never takes does not hold up the rest', async () => {
  const server = syncServer()
  const a = await phoneAt()
  const sets = Array.from({ length: 30 }, (_, i) => ({ set_number: i + 1, reps: 8, weight: 50 }))
  for (let i = 0; i < 250; i++) {
    await a.api.workoutAPI.create(workout({ name: `${i} ü`, started_at: new Date(Date.UTC(2025, 0, 1) + i * 86_400_000).toISOString(), exercises: [{ exercise_id: 2, sets }] }))
  }
  const store = new Store(nodeSource(a.path))
  await store.write((tx) => tx.put({ kind: 'food', uid: 'huge', body: { name: 'é'.repeat(70_000) } }))
  await store.write((tx) => tx.put({ kind: 'food', uid: 'odd', body: { name: 'odd' } }))
  await store.close()
  server.before = (r) => { if (r.docs?.some((d) => d.uid === 'odd')) throw server.refuse(400, 'SYNC_DOCUMENT_INVALID', { uid: 'odd' }) }
  await visit(a, server)
  const lots = server.requests.filter((r) => r.docs).map((r) => bytesOf(JSON.stringify(r)))
  expect(lots.length).toBeGreaterThan(1)
  expect(Math.max(...lots)).toBeLessThan(900 * 1024)
  expect(await a.sync.state()).toMatchObject({ waiting: 0, refused: 2, at: expect.any(String) })
  const b = await phoneAt()
  server.page = 1
  await visit(b, server)
  expect(await b.api.workoutAPI.summaries({ limit: 400 })).toHaveLength(250)
})

it('counts bytes as they are sent', () => {
  for (const text of ['abc', 'é', '～', '😀', 'a😀é～']) expect(bytesOf(text)).toBe(Buffer.byteLength(text))
})

it.each([
  ['the plan has ended', 402, 'SUBSCRIPTION_REQUIRED', 'lapsed'],
  ['the account is full', 413, 'SYNC_ACCOUNT_FULL', 'full'],
])('%s: keeps what is here, says so, and still takes', async (_name, status, code, trouble) => {
  const server = syncServer()
  const [a, b] = [await phoneAt(), await phoneAt()]
  await visit(a, server)
  await b.api.weightAPI.log({ weight: 170, logged_on: '2026-03-01', logged_at: '2026-03-01T10:00:00.000Z' } as any)
  await visit(b, server)
  await a.api.weightAPI.log({ weight: 180 })
  server.before = (r) => { if (r.docs) throw server.refuse(status, code) }
  expect((await visit(a, server)).trouble).toBe(trouble)
  expect(await a.api.weightAPI.list()).toHaveLength(2)
  expect((await a.sync.state()).waiting).toBe(1)
  // Not sent again at every visit: one question each, until some hours have passed or the person asks.
  const before = server.requests.length
  for (let i = 0; i < 5; i++) expect((await visit(a, server)).trouble).toBe(trouble)
  expect(server.requests.slice(before).map((r) => !!r.docs)).toEqual([false, false, false, false, false])
  server.before = null
  if (trouble === 'full') clock.at += 7 * 3_600_000
  expect((await a.sync.run('me', server.send, undefined, trouble === 'lapsed')).trouble).toBeNull()
  await visit(b, server)
  expect(await b.api.weightAPI.list()).toHaveLength(2)
})

it('a date far ahead: nothing is lost, and what was logged then is dated anew once it is put right', async () => {
  const server = syncServer()
  const real = clock.at
  const [a, b] = [await phoneAt(), await phoneAt()]
  await visit(a, server)
  server.before = (r) => {
    const ahead = r.docs?.find((d) => Date.parse(d.edited_at) > real + 48 * 3_600_000)
    if (ahead) throw server.refuse(400, 'SYNC_CLOCK_AHEAD', { uid: ahead.uid })
  }
  clock.at = real + 400 * 86_400_000
  await a.api.weightAPI.log({ weight: 180 })
  expect((await visit(a, server)).trouble).toBe('clock')
  expect((await a.sync.state()).waiting).toBe(1)
  clock.at = real + 60_000
  expect((await visit(a, server)).trouble).toBeNull()
  await visit(b, server)
  expect((await b.api.weightAPI.list())[0].weight).toBe(180)
  await same(a, b)
})

it('a date ahead: an edit put right stays later than the version other phones have', async () => {
  const server = syncServer()
  const real = clock.at
  const hour = 3_600_000
  const [a, b] = [await phoneAt(), await phoneAt()]
  await visit(a, server)
  server.before = (r) => {
    const ahead = r.docs?.find((d) => Date.parse(d.edited_at) > real + 48 * hour)
    if (ahead) throw server.refuse(400, 'SYNC_CLOCK_AHEAD', { uid: ahead.uid })
  }
  clock.at = real + 40 * hour
  const log = await a.api.weightAPI.log({ weight: 180 })
  await visit(a, server)
  clock.at = real + 60 * hour
  await a.api.weightAPI.update(log.id, { weight: 185 } as any)
  expect((await visit(a, server)).trouble).toBe('clock')
  clock.at = real
  await visit(a, server)
  await visit(b, server)
  expect((await b.api.weightAPI.list())[0].weight).toBe(185)
  await same(a, b)
})

it('settings survive two phones that began at once and a third that joins later', async () => {
  const server = syncServer()
  const [a, b] = [await phoneAt(), await phoneAt()]
  await visit(a, server)
  await visit(b, server)
  await b.api.userAPI.updateSettings({ weight_unit: 'lbs', onboarding_done: true })
  tick()
  await a.api.userAPI.updateSettings({ weight_unit: 'kg', onboarding_done: true })
  for (const p of [a, b, a, b]) await visit(p, server)
  for (const page of [100, 1]) {
    server.page = page
    const c = await phoneAt()
    tick()
    await c.api.userAPI.updateSettings({ weight_unit: 'lbs', onboarding_done: true })
    for (const p of [c, a, b, c]) await visit(p, server)
    for (const p of [a, b, c]) expect(await p.api.userAPI.getSettings()).toMatchObject({ weight_unit: 'kg', onboarded_at: expect.any(String) })
    await same(a, b, c)
  }
})

it('where a phone is stays its own, and noting it is no edit', async () => {
  const server = syncServer()
  const [a, b] = [await phoneAt(), await phoneAt()]
  await a.api.userAPI.updateSettings({ weight_unit: 'lbs', timezone: 'Europe/Madrid' })
  await visit(a, server)
  await visit(b, server)
  tick()
  await a.api.userAPI.updateSettings({ weight_unit: 'kg', protein_target: 150 })
  tick()
  await b.api.userAPI.updateSettings({ timezone: 'Asia/Tokyo' })
  expect((await b.sync.state()).waiting).toBe(0)
  for (const p of [b, a, b]) await visit(p, server)
  expect(await b.api.userAPI.getSettings()).toMatchObject({ weight_unit: 'kg', protein_target: 150, timezone: 'Asia/Tokyo' })
  expect(await a.api.userAPI.getSettings()).toMatchObject({ weight_unit: 'kg', timezone: 'Europe/Madrid' })
  await same(a, b)
})

it('an exercise only the newer app knows keeps its place in what the older one edits', async () => {
  const server = syncServer()
  const extra = { ...catalogue[0], n: 90_001, id: 'ffffffff-0000-4000-8000-000000090001' }
  const a = await phoneAt(undefined, undefined, [...catalogue, extra])
  const program = await a.api.programAPI.create({ name: 'P', days: [{ name: 'A', is_rest_day: false, exercises: [{ exercise_id: extra.n, sets: [{ set_number: 1, target_reps: 5 }] }, { exercise_id: 2, sets: [{ set_number: 1, target_reps: 5 }] }] }] } as any)
  await visit(a, server)
  const b = await phoneAt()
  await visit(b, server)
  tick()
  const [theirs] = await b.api.programAPI.list()
  await b.api.programAPI.updateInfo(theirs.id, { name: 'Renamed' } as any)
  const day = theirs.days![0]
  await b.api.workoutAPI.create(workout({ program_id: theirs.id, program_day_id: day.id, exercises: day.exercises!.map((e) => ({ exercise_id: e.exercise_id, sets: [{ set_number: 1, reps: 5, weight: 40 }] })) }))
  await visit(b, server)
  await visit(a, server)
  expect((await a.api.programAPI.list())[0]).toMatchObject({ id: program.id, name: 'Renamed', days: [{ exercises: [{ exercise_id: extra.n }, { exercise_id: 2 }] }] })
  expect((await a.api.workoutAPI.list())[0].exercises!.map((e) => e.exercise_id)).toEqual([extra.n, 2])
  await same(a, b)
})

it("never mixes two accounts, unless the person says the data is this account's now", async () => {
  const [mine, theirs] = [syncServer(), syncServer()]
  const a = await phoneAt()
  await a.api.weightAPI.log({ weight: 180 })
  await visit(a, mine)
  await expect(visit(a, theirs, 'someone else')).rejects.toMatchObject({ name: 'OtherAccountError' })
  expect(theirs.requests).toEqual([])
  await a.sync.forget()
  await visit(a, theirs, 'someone else')
  const b = await phoneAt()
  await visit(b, theirs, 'someone else')
  expect(await b.api.weightAPI.list()).toHaveLength(1)
})

it('no signal: rejects as it came, and says since when it waits', async () => {
  const server = syncServer()
  const a = await phoneAt()
  await visit(a, server)
  const { at } = await a.sync.state()
  await a.api.weightAPI.log({ weight: 180 })
  const lost = Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' })
  await expect(a.sync.run('me', async () => { throw lost })).rejects.toBe(lost)
  expect(await a.sync.state()).toEqual({ account: 'me', partial: false, at, waiting: 1, refused: 0 })
})

it('says that only some of an account is here while its first download is broken off', async () => {
  const a = await phoneAt()
  const parts = [{ epoch: 'e', seq: 1, more: true, parcels: [] }]
  await expect(a.sync.run('me', async () => { const part = parts.shift(); if (!part) throw new Error('Network Error'); return part as never })).rejects.toThrow('Network Error')
  expect(await a.sync.state()).toMatchObject({ account: 'me', partial: true })
  await a.sync.run('me', async () => ({ epoch: 'e', seq: 2, more: false, parcels: [] }) as never)
  expect(await a.sync.state()).toMatchObject({ account: 'me', partial: false })
})

it('an answer that lands after "delete everything" begins no new database', async () => {
  const server = syncServer()
  const a = await phoneAt()
  await a.api.weightAPI.log({ weight: 180 })
  await visit(a, server)
  await expect(a.sync.run('me', async (r) => { const answer = await server.send({ ...r, after: 0, epoch: '' }); await a.phone.erase(); return answer }))
    .rejects.toMatchObject({ response: { status: 401 } })
  expect(await a.phone.find()).toBeNull()
})

it('an entry that cannot be read is passed over and the rest is taken', async () => {
  const quiet = jest.spyOn(console, 'warn').mockImplementation(() => {})
  const server = syncServer()
  const doc = (uid: string, kind: string, body: any) => ({ uid, kind, day: null, at: null, edited_at: '2026-03-01T00:00:00.000Z', deleted_at: null, body })
  await server.send({ epoch: '', after: 0, push: '1', docs: [doc('a', 'workout', { name: 'no exercises' }), doc('b', 'program', { days: 7 }), doc('c', 'food', null), null as any, doc('d', 'favourite', { name: 'Rice' })] })
  const a = await phoneAt()
  await visit(a, server)
  expect((await a.docs()).map((d) => d.uid)).toEqual(['d'])
  expect(quiet).toHaveBeenCalledTimes(4)
  quiet.mockRestore()
})

it('a backup file loaded on one phone reaches the other, brought-back rows too', async () => {
  const server = syncServer()
  const [a, b] = [await phoneAt(), await phoneAt()]
  await filled(a)
  await visit(a, server)
  await visit(b, server)
  const file = await a.phone.backup.write()
  tick()
  await a.api.workoutAPI.delete((await a.api.workoutAPI.summaries())[0].id)
  await visit(a, server)
  await visit(b, server)
  expect(await b.api.workoutAPI.summaries()).toHaveLength(1)
  tick()
  await a.phone.backup.load(await a.phone.backup.read(file), { bringBackDeleted: true })
  await visit(a, server)
  await visit(b, server)
  expect(await b.api.workoutAPI.summaries()).toHaveLength(2)
  await same(a, b)
})

it('tells of an edit here, not of what came', async () => {
  const server = syncServer()
  const [a, b] = [await phoneAt(), await phoneAt()]
  await a.api.weightAPI.log({ weight: 180 })
  await visit(a, server)
  const told = jest.fn()
  const stop = b.sync.onEdited(told)
  await visit(b, server)
  expect(told).not.toHaveBeenCalled()
  await b.api.weightAPI.log({ weight: 181, logged_on: '2026-03-01', logged_at: '2026-03-01T10:00:00.000Z' } as any)
  expect(told).toHaveBeenCalledTimes(1)
  stop()
  await b.api.userAPI.updateSettings({ weight_unit: 'kg' })
  expect(told).toHaveBeenCalledTimes(1)
})

// ---- a write nobody made never beats one somebody did (docs/guides/sync.md)

/** Two phones in step, with a program one workout was made from. */
async function inStep() {
  const server = syncServer()
  const [a, b] = [await phoneAt(), await phoneAt()]
  await filled(a)
  for (const p of [a, b]) await visit(p, server)
  const all = async () => { for (const p of [a, b, a]) await visit(p, server); return same(a, b) }
  const program = async (p: Phone) => (await p.api.programAPI.list())[0]
  const monday = async (p: Phone) => (await p.api.workoutAPI.summaries()).find((w) => w.program_id || w.name === 'Monday')!
  tick()
  return { server, a, b, all, program, monday }
}

it.each([
  ['deleting its program', (p: Phone, id: number) => p.api.programAPI.delete(id)],
  ['a program saved without its day', (p: Phone, id: number) => p.api.programAPI.update(id, { name: 'New', day_ids_known: true, days: [{ name: 'B', exercises: [{ exercise_id: 2, sets: [{ target_reps: 5 }] }] }] } as any)],
])('%s does not undo what another phone did to a workout', async (_name, act) => {
  for (const change of ['correct', 'delete'] as const) {
    const { a, b, all, program, monday } = await inStep()
    const { id } = await monday(b)
    if (change === 'correct') await b.api.workoutAPI.updateInfo(id, { name: 'Corrected' })
    else await b.api.workoutAPI.delete(id)
    tick()
    await act(a, (await program(a)).id)
    await all()
    const names = (await a.api.workoutAPI.summaries()).map((w) => w.name)
    expect(names.sort()).toEqual(change === 'correct' ? ['Corrected', 'Mine'] : ['Mine'])
  }
})

const beaten = async (p: Phone, weight = 60) => {
  const [program] = await p.api.programAPI.list()
  const day = program.days![0]
  return p.api.workoutAPI.create(workout({
    name: 'Better', started_at: new Date(clock.at).toISOString(), program_id: program.id, program_day_id: day.id,
    exercises: [{ exercise_id: 2, sets: [{ set_number: 1, reps: 8, weight, program_set_id: day.exercises![0].sets[0].id }] }],
  }))
}
const firstSet = async (p: Phone) => (await p.api.programAPI.list())[0].days![0].exercises![0].sets[0]

it('finishing a workout does not undo what another phone did to its program, and both keep the suggestion', async () => {
  const { a, b, all, program } = await inStep()
  await b.api.programAPI.updateInfo((await program(b)).id, { name: 'Renamed' })
  await b.api.programAPI.addDay((await program(b)).id, { name: 'New day' } as any)
  tick()
  expect((await beaten(a)).progression).toMatchObject({ count: 1 })
  expect(await firstSet(a)).toMatchObject({ target_weight: 50, suggested_weight: 60 })
  await all()
  for (const p of [a, b]) {
    expect(await program(p)).toMatchObject({ name: 'Renamed', days: [{}, { name: 'New day' }] })
    expect(await firstSet(p)).toMatchObject({ target_weight: 50, suggested_weight: 60, suggested_is_pr: true })
  }
})

it.each(['accept', 'dismiss'] as const)('a suggestion answered (%s) on one phone is answered on the other, a workout finished there meanwhile too', async (how) => {
  const { a, b, all, program } = await inStep()
  await beaten(a, 60)
  await all()
  tick()
  const id = (await firstSet(b)).id!
  await b.api.programAPI.resolveSuggestions((await program(b)).id, { accept: [], dismiss: [], [how]: [id] })
  expect(await firstSet(b)).not.toHaveProperty('suggested_weight')
  await all()
  for (const p of [a, b]) {
    expect(await firstSet(p)).toMatchObject({ target_weight: how === 'accept' ? 60 : 50 })
    expect(await firstSet(p)).not.toHaveProperty('suggested_weight')
  }
  // Judged against the old target on a phone that has not heard: it says nothing of the new one.
  tick()
  await b.api.programAPI.updateExercise((await program(b)).id, (await program(b)).days![0].id!, (await program(b)).days![0].exercises![0].id!, { sets: [{ id, target_weight: 70 }] } as any)
  tick()
  await beaten(a, 65)
  await all()
  for (const p of [a, b]) {
    expect(await firstSet(p)).toMatchObject({ target_weight: 70 })
    expect(await firstSet(p)).not.toHaveProperty('suggested_weight')
  }
})

const answerIt = async (p: Phone, how: 'accept' | 'dismiss') =>
  p.api.programAPI.resolveSuggestions((await p.api.programAPI.list())[0].id, { accept: [], dismiss: [], [how]: [(await firstSet(p)).id!] })
const aim = async (p: Phone, target_weight: number) => {
  const [g] = await p.api.programAPI.list()
  const e = g.days![0].exercises![0]
  await p.api.programAPI.updateExercise(g.id, g.days![0].id!, e.id!, { sets: [{ id: e.sets[0].id, target_weight }] } as any)
}

it('dismissing a suggestion says nothing of a better one this phone has not heard of', async () => {
  const { a, b, all } = await inStep()
  await beaten(b, 60)
  await all()
  tick()
  await beaten(a, 70)
  tick()
  await answerIt(b, 'dismiss')
  await all()
  for (const p of [a, b]) expect(await firstSet(p)).toMatchObject({ target_weight: 50, suggested_weight: 70 })
})

it('answering a suggestion says nothing of a better one earned before, unheard', async () => {
  for (const how of ['dismiss', 'accept'] as const) {
    const { a, b, all } = await inStep()
    await beaten(a, 70)
    tick()
    await beaten(b, 60)
    await answerIt(b, how)
    await all()
    for (const p of [a, b]) expect(await firstSet(p)).toMatchObject({ target_weight: how === 'accept' ? 60 : 50, suggested_weight: 70 })
    await answerIt(a, 'dismiss')
    await all()
    for (const p of [a, b]) expect(await firstSet(p)).not.toHaveProperty('suggested_weight')
  }
})

it('the same lift again after a suggestion was dismissed is suggested again', async () => {
  const { a } = await inStep()
  await beaten(a, 60)
  await answerIt(a, 'dismiss')
  tick()
  await beaten(a, 60)
  expect(await firstSet(a)).toMatchObject({ suggested_weight: 60 })
})

it('a target lowered by hand is not followed by what was lifted before', async () => {
  const { a } = await inStep()
  await beaten(a, 60)
  await aim(a, 40)
  expect(await firstSet(a)).not.toHaveProperty('suggested_weight')
})

it('an offer that cannot be read stops no program from being read', async () => {
  const { a, b, all } = await inStep()
  await beaten(a, 60)
  const doc = (await a.docs()).find((d) => d.kind === 'workout' && d.body!.offers)!
  const store = new Store(nodeSource(a.path), { now: () => new Date(clock.at) })
  await store.write((tx) => tx.put({ kind: 'workout', uid: doc.uid, day: doc.day, at: doc.at, body: { ...(doc.body as any), offers: [null, { set: 5 }, 'x'] } }))
  await store.close()
  await all()
  expect(await firstSet(b)).toMatchObject({ target_weight: 50 })
})

it('a target set back to what it was brings no old suggestion with it', async () => {
  const { a, b, all } = await inStep()
  await beaten(a, 60)
  await aim(b, 60)
  tick()
  await all()
  for (const p of [a, b]) expect(await firstSet(p)).not.toHaveProperty('suggested_weight')
  await aim(b, 50)
  await all()
  for (const p of [a, b]) expect(await firstSet(p)).not.toHaveProperty('suggested_weight')
})

it('a suggestion goes with its workout, and the one another workout earned shows', async () => {
  const { a } = await inStep()
  const typo = await beaten(a, 65)
  tick()
  expect((await beaten(a, 60)).progression).toBeUndefined()
  expect(await firstSet(a)).toMatchObject({ suggested_weight: 65 })
  await a.api.workoutAPI.delete(typo.id)
  expect(await firstSet(a)).toMatchObject({ suggested_weight: 60 })
})

it('a workout finished after its program was deleted elsewhere is the same on both', async () => {
  const { server, a, b, all, program } = await inStep()
  const g = await program(a)
  await b.api.programAPI.delete((await program(b)).id)
  for (const p of [b, a]) await visit(p, server)
  const late = await a.api.workoutAPI.create(workout({ name: 'Late', program_id: g.id, program_day_id: g.days![0].id }))
  expect((await a.api.workoutAPI.summary(late.id)).program_id).toBe(g.id)
  await all()
  for (const p of [a, b]) expect((await p.api.workoutAPI.summaries()).find((w) => w.name === 'Late')!.program_id).toEqual(expect.any(Number))
})

it('noting the time zone writes nothing else into settings that came from elsewhere', async () => {
  const { a, b, all } = await inStep()
  const store = new Store(nodeSource(a.path), { now: () => new Date(clock.at) })
  await store.write(async (tx) => { const [s] = await tx.list<any>('settings'); await tx.put({ kind: 'settings', uid: s.uid, body: { onboarded_at: s.body.onboarded_at } }) })
  await store.close()
  await all()
  await b.api.userAPI.updateSettings({ timezone: 'Asia/Tokyo' })
  await same(a, b)
})

it('two phones that both beat a target: the better one is suggested', async () => {
  const { a, b, all } = await inStep()
  await beaten(a, 65)
  tick()
  await beaten(b, 60)
  await all()
  for (const p of [a, b]) expect(await firstSet(p)).toMatchObject({ suggested_weight: 65 })
})

it('logging a food brings the own food up to date, and not over what another phone did to it', async () => {
  const rice = (more: object) => ({ name: 'My rice', calories: 200, protein: 4, carbs: 44, fat: 1, meal: 'lunch', servings: 1, ...more }) as any
  const own = async (p: Phone) => (await p.docs()).filter((d) => d.kind === 'own_food' && !d.deleted_at)
  const { a, b, all } = await inStep()
  await a.api.foodAPI.log(rice({ own: true }))
  await all()
  tick()
  await a.api.foodAPI.log(rice({ calories: 210 }))
  expect((await own(a))[0].body).toMatchObject({ calories: 210 })
  await all()
  tick()
  await b.api.foodAPI.log(rice({ calories: 300, own: true }))
  tick()
  await a.api.foodAPI.log(rice({ calories: 215 }))
  await all()
  expect((await own(a))[0].body).toMatchObject({ calories: 300 })
})

it('settings nobody chose never stand over chosen ones', async () => {
  const server = syncServer()
  const [a, b] = [await phoneAt(), await phoneAt()]
  for (const p of [a, b]) await visit(p, server)
  await a.api.userAPI.updateSettings({ weight_unit: 'kg', display_name: 'Sam' })
  tick()
  await b.api.userAPI.updateSettings({ timezone: 'Asia/Tokyo' })
  for (const p of [a, b, a]) await visit(p, server)
  for (const p of [a, b]) expect(await p.api.userAPI.getSettings()).toMatchObject({ weight_unit: 'kg', display_name: 'Sam' })
})

// Three phones doing what people do, in an order nobody chose. SOAK=200 runs more of them.
const seeds = Array.from({ length: Number(process.env.SOAK ?? 3) }, (_, i) => i + 1)
it.each(seeds)('three phones end alike: %s', async (seed) => {
  let state = seed * 7919
  const random = (n: number) => { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; return Math.floor((state / 0x7fffffff) * n) % n }
  const server = syncServer()
  const here = [await phoneAt(), await phoneAt(), await phoneAt()]
  let restore = server.save()
  const pick = <T>(list: T[]): T | undefined => list[random(list.length || 1)]
  for (let n = 0; n < 120; n++) {
    const p = here[random(3)]
    // Phones do not agree on the time.
    clock.at += random(120_000) - 30_000
    const day = `2026-03-0${1 + random(4)}`
    // Of two begun in one moment each phone puts the one it made or got later first.
    const startedAt = new Date(Date.parse('2026-03-04T04:00:00.000Z') + ((n * 37) % 120) * 60_000).toISOString()
    const program = async () => pick(await p.api.programAPI.list())
    const planned = async () => { const g = await program(); const d = pick((g?.days ?? []).filter((x) => x.exercises!.length > 0)); return d && { g: g!, d } }
    // What a person does, and the one kind of document it is about.
    const edits: [Kind, () => Promise<unknown>][] = [
      ['weight', () => p.api.weightAPI.log({ weight: 100 + n, logged_on: day, logged_at: `${day}T10:00:00.000Z` } as any)],
      ['weight', async () => { const w = pick(await p.api.weightAPI.list()); if (w) await p.api.weightAPI.delete(w.id) }],
      ['weight', async () => { const w = pick(await p.api.weightAPI.list()); if (w) await p.api.weightAPI.update(w.id, { weight: n + 1, logged_on: day, logged_at: `${day}T11:00:00.000Z` } as any) }],
      ['workout', async () => {
        const g = await program()
        await p.api.workoutAPI.create(workout({ name: `w${n}`, started_at: startedAt, ...(g && { program_id: g.id, program_day_id: g.days![0]?.id }) }))
      }],
      ['workout', () => finish()], ['workout', () => finish()],
      ['workout', async () => { const w = pick(await p.api.workoutAPI.summaries()); if (w) await p.api.workoutAPI.delete(w.id) }],
      ['workout', async () => { const w = pick(await p.api.workoutAPI.summaries()); if (w) await p.api.workoutAPI.updateInfo(w.id, { name: `r${n}` }) }],
      ['program', () => p.api.programAPI.create({ ...push, name: `p${n}` } as any)],
      ['program', async () => { const at = await planned(); if (at) await p.api.programAPI.removeExercise(at.g.id, at.d.id!, at.d.exercises![0].id!) }],
      ['program', async () => { const g = await program(); if (g && random(2) === 0) await p.api.programAPI.delete(g.id) }],
      ['program', async () => { const at = await planned(); const e = at?.d.exercises![0]; if (e) await p.api.programAPI.updateExercise(at!.g.id, at!.d.id!, e.id!, { sets: [{ id: e.sets[0].id, target_weight: 50 + random(3) }] } as any) }],
      ['program', async () => { const g = await program(); if (g) await p.api.programAPI.updateInfo(g.id, { name: `g${n}` }) }],
      ['program', async () => { const g = await program(); if (g) await p.api.programAPI.addDay(g.id, { ...push.days[0], name: `d${n}` } as any) }],
      ['program', async () => {
        const g = await program()
        const d = pick(g?.days ?? [])
        if (!d) return
        await p.api.programAPI.removeDay(g!.id, d.id!)
        if (random(2) === 0) await p.api.programAPI.restoreDay(g!.id, d.id!)
      }],
      ['program', async () => { const g = await program(); if (g && g.days!.length > 1) await p.api.programAPI.orderDays(g.id, g.days!.map((d) => d.id!).reverse()) }],
      ['program', async () => {
        const g = await program()
        const waiting = (g?.days ?? []).flatMap((d) => d.exercises!).flatMap((e) => e.sets).filter((x) => x.suggested_reps != null).map((x) => x.id!)
        if (waiting.length > 0) await p.api.programAPI.resolveSuggestions(g!.id, random(2) ? { accept: waiting, dismiss: [] } : { accept: [], dismiss: waiting })
      }],
      ['favourite', () => p.api.savedFoodsAPI.create({ name: `f${random(3)}`, calories: n } as any)],
      ['settings', () => p.api.userAPI.updateSettings({ days_per_week: 1 + random(6) })],
    ]
    // A workout of a program, its target beaten or not.
    async function finish() {
      const at = await planned()
      if (!at) return
      const [e] = at.d.exercises!
      await p.api.workoutAPI.create(workout({
        name: `w${n}`, started_at: startedAt, program_id: at.g.id, program_day_id: at.d.id,
        exercises: [{ exercise_id: e.exercise_id, sets: [{ set_number: 1, reps: 8, weight: (e.sets[0].target_weight ?? 0) + random(4) - 1, program_set_id: e.sets[0].id }] }],
      }))
    }
    const visits: (() => Promise<unknown>)[] = [
      () => visit(p, server), () => visit(p, server), () => visit(p, server), () => visit(p, server),
      () => p.sync.run('me', async (r) => { await server.send(r); throw new Error('no signal') }).catch(() => {}),
      async () => { if (random(3) === 0) restore = server.save() },
      async () => { if (random(4) === 0) { restore(); server.restored() } },
    ]
    server.page = 1 + random(5)
    const next = random(edits.length + visits.length)
    if (next >= edits.length) { await visits[next - edits.length](); continue }
    const [kind, act] = edits[next]
    const before = new Map((await p.docs()).map((d) => [d.uid, d.edited_at]))
    await act()
    // Nothing else may have become an edit, or it would stand over what another phone did to it.
    const changed = (await p.docs()).filter((d) => d.edited_at !== before.get(d.uid)).map((d) => d.kind)
    // The days planned a week are kept with the setting they come from (weeks.ts).
    const about = kind === 'settings' ? changed.filter((k) => k !== 'week_number') : changed
    expect(about.filter((k) => k !== kind)).toEqual([])
    if (kind !== 'weight') expect(about.length).toBeLessThanOrEqual(1)
  }
  // What a restore took away is offered again once a phone has noticed, and then goes round.
  for (let i = 0; i < 3; i++) for (const p of here) await visit(p, server)
  const docs = await same(...here)
  // The same numbers aside: what each phone shows of its programs, what is suggested and trained too.
  const shown = async (p: Phone) => (await p.api.programAPI.list()).map((g) => [g.name, g.current_day_index, g.days!.map((d) => [d.name, (g.done_day_ids ?? []).includes(d.id!), d.exercises!.map((e) => e.sets.map(({ id: _, ...x }) => x))])])
    .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
  for (const p of here.slice(1)) expect(await shown(p)).toEqual(await shown(here[0]))
  expect(docs.filter((d) => d.kind === 'settings' && !d.deleted_at).length).toBeLessThanOrEqual(1)
  const days = docs.filter((d) => d.kind === 'weight' && !d.deleted_at).map((d) => d.day)
  expect(new Set(days).size).toBe(days.length)
  for (const p of here) expect(await p.sync.state()).toMatchObject({ waiting: 0, refused: 0 })
})
