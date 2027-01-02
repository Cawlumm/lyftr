import { createServer } from 'http'
import type { AddressInfo } from 'net'
import type { AccountDeps } from '../backend'
import { mayMakeRoutine } from '../pro/access'
import type { Grant } from '../types'
import { createPhone } from './client'
import { accountServer, type AccountServer } from './testing/accountServer'
import { catalogue } from './testing/catalogue'
import { nodeSource } from './testing/nodeDriver'
import { tempDir } from './testing/temp'
import bundled from '../../../../apps/app/assets/exercises.json'
import type { CatalogExercise } from './context'

// The starter mark and the grant of a session, on whole phones with an account.
const temp = tempDir()
let server: AccountServer
let line: ReturnType<typeof createServer>
let url = ''
// What the hosted service adds to the answers that carry a session.
let said: Grant = {}
// Refuses the next visit, so that the phone renews its session.
let lapse = false

beforeAll(async () => {
  server = await accountServer(temp('server'))
  line = createServer((req, res) => {
    const parts: Buffer[] = []
    req.on('data', (part) => parts.push(part)).on('end', async () => {
      if (lapse && req.url!.endsWith('/sync')) {
        lapse = false
        res.writeHead(401, { 'Content-Type': 'application/json' }).end('{"code":"SESSION_EXPIRED"}')
        return
      }
      const { authorization } = req.headers
      const answer = await fetch(server.url + req.url, {
        method: req.method, body: parts.length ? Buffer.concat(parts).toString() : undefined,
        headers: { 'Content-Type': 'application/json', ...(authorization && { authorization }) },
      })
      let text = await answer.text()
      const body = text ? JSON.parse(text) : null
      if (body?.data?.refresh_token) text = JSON.stringify({ ...body, data: { ...body.data, ...said } })
      res.writeHead(answer.status, { 'Content-Type': 'application/json' }).end(text)
    })
  })
  await new Promise<void>((done) => { line.listen(0, '127.0.0.1', done) })
  url = `http://127.0.0.1:${(line.address() as AddressInfo).port}`
}, 30_000)

const phones: { account: { signOut: () => Promise<void> } }[] = []
afterEach(async () => { said = {}; for (const p of phones.splice(0)) await p.account.signOut() })
afterAll(async () => {
  await new Promise<void>((done) => { line.close(() => done()); line.closeAllConnections() })
  await server.close()
})

const PASSWORD = 'Made-up-pass-1234'
let made = 0
const email = () => `limit${++made}-${Date.now()}@lyftr.local`

async function phoneAt(path = temp(`p${++made}.db`), kept = new Map<string, string>(), list: readonly CatalogExercise[] = catalogue) {
  const phone = createPhone({ source: nodeSource(path), catalogue: () => list, version: '1' })
  const deps: AccountDeps = {
    storage: { get: async (k) => kept.get(k) ?? null, set: async (k, v) => { kept.set(k, v) }, remove: async (k) => { kept.delete(k) } },
    url, inUse: () => true, isForeground: () => true, onReceived: () => {},
  }
  const account = phone.account(deps)
  await account.hydrate()
  phones.push({ account })
  return { path, kept, phone, account, api: phone.backend({ onHistoryChanged: () => {} }), grant: () => account.use.getState().grant }
}

const full = bundled.exercises as CatalogExercise[]
const answers = { goal: 'build_muscle' as const, experience: 'some' as const, days_per_week: 3, equipment: ['barbell', 'dumbbell', 'machine', 'cable'] }
const own = (name: string) => ({ name, notes: '', days: [] })

it('keeps what a session says, takes a changed limit, and never loses the shop_id', async () => {
  said = { free_limits: { programs: 3 }, shop_id: 'MADEUPSHOPID' }
  const a = await phoneAt()
  await a.account.register(email(), PASSWORD)
  expect(a.grant()).toEqual({ free_limits: { programs: 3 }, shop_id: 'MADEUPSHOPID' })

  // A start without any signal knows it still.
  expect((await phoneAt(a.path, a.kept)).grant()).toEqual({ free_limits: { programs: 3 }, shop_id: 'MADEUPSHOPID' })

  // A renewal that says no limit is no limit; one that says no shop_id takes none away.
  said = {}
  lapse = true
  await a.account.now()
  for (let i = 0; i < 50 && a.grant()?.free_limits; i++) await new Promise((r) => { setTimeout(r, 20) })
  expect(a.grant()).toEqual({ shop_id: 'MADEUPSHOPID' })

  await a.account.signOut()
  expect(a.grant()).toBeNull()
  expect([...a.kept.keys()]).toEqual([])
})

it('has no limit from a server that says nothing', async () => {
  const a = await phoneAt()
  await a.account.register(email(), PASSWORD)
  expect(a.grant()).toEqual({})
})

it('marks the starter plan only, on this phone and the next, and leaves two phones\' routines above the limit', async () => {
  const me = email()
  const a = await phoneAt(undefined, undefined, full)
  await a.account.register(me, PASSWORD)
  const starter = await a.api.programAPI.createStarter({ client_id: '99999999-9999-4999-8999-000000000001', ...answers })
  expect(starter.starter).toBe(true)
  expect((await a.api.programAPI.create(own('one'))).starter).toBeUndefined()
  await a.account.now()

  const b = await phoneAt(undefined, undefined, full)
  await b.account.signIn(me, PASSWORD)
  // Both make two more without having heard of each other.
  for (const name of ['two', 'three']) await a.api.programAPI.create(own(`a ${name}`))
  for (const name of ['two', 'three']) await b.api.programAPI.create(own(`b ${name}`))
  await a.account.now()
  await b.account.now()
  await a.account.now()

  for (const p of [a, b]) {
    const all = await p.api.programAPI.list({ limit: 100 })
    expect(all.length).toBe(6)
    expect(all.filter((r) => r.starter).map((r) => r.id).length).toBe(1)
    expect(mayMakeRoutine({ access: { pro: false }, limit: 3, routines: all })).toBe(false)
  }
})

it('two phones that each made a generated plan keep both, and only one is free of the count', async () => {
  const me = email()
  const a = await phoneAt(undefined, undefined, full)
  await a.account.register(me, PASSWORD)
  const b = await phoneAt(undefined, undefined, full)
  await b.account.signIn(me, PASSWORD)
  await a.api.programAPI.createStarter({ client_id: '99999999-9999-4999-8999-000000000003', ...answers })
  await b.api.programAPI.createStarter({ client_id: '99999999-9999-4999-8999-000000000004', ...answers })
  await a.api.programAPI.create(own('one'))
  await b.api.programAPI.create(own('two'))
  await a.account.now()
  await b.account.now()
  await a.account.now()

  const ask = (routines: { starter?: boolean }[], starter?: boolean) => mayMakeRoutine({ access: { pro: false }, limit: 3, routines, starter })
  for (const p of [a, b]) {
    const all = await p.api.programAPI.list({ limit: 100 })
    expect([all.length, all.filter((r) => r.starter).length]).toEqual([4, 2])
    expect(ask(all)).toBe(false)
    expect(ask(all, true)).toBe(false)
  }

  // With both gone the next generated plan is the free one again, with two of their own.
  for (const r of (await a.api.programAPI.list()).filter((p) => p.starter)) await a.api.programAPI.delete(r.id)
  await a.api.programAPI.create(own('three'))
  const left = await a.api.programAPI.list()
  expect(ask(left)).toBe(false)
  expect(ask(left, true)).toBe(true)
})

it('a starter plan from before the mark is known by what it was asked for under, also from a file', async () => {
  const a = await phoneAt(undefined, undefined, full)
  await a.phone.start()
  await a.api.programAPI.createStarter({ client_id: '99999999-9999-4999-8999-000000000002', ...answers })
  await a.api.programAPI.create(own('mine'))
  const file = JSON.parse(await a.phone.backup.write())
  for (const program of file.programs) delete program.starter

  const b = await phoneAt(undefined, undefined, full)
  await b.phone.backup.load(await b.phone.backup.read(JSON.stringify(file)))
  const all = await b.api.programAPI.list()
  expect(all.map((r) => [r.name === 'mine', !!r.starter]).sort()).toEqual([[false, true], [true, false]])
})
