import { createServer } from 'http'
import type { AddressInfo } from 'net'
import type { AccountDeps } from '../backend'
import { createPhone } from './client'
import { accountServer, type AccountServer } from './testing/accountServer'
import { catalogue } from './testing/catalogue'
import { nodeSource } from './testing/nodeDriver'
import { tempDir } from './testing/temp'

// Whole phones with an account, over HTTP. LYFTR_API=/path/to/lyftr-api runs the same against a built
// server (docs/guides/sync.md).
const temp = tempDir()
let server: AccountServer
let made = 0
beforeAll(async () => { server = await accountServer(temp('server')) }, 30_000)
const phones: { account: { signOut: () => Promise<void> } }[] = []
afterEach(async () => { for (const p of phones.splice(0)) await p.account.signOut() })
afterAll(() => server.close())

const PASSWORD = 'Made-up-pass-1234'
const email = () => `p${++made}-${Date.now()}@lyftr.local`

async function phoneAt(path = temp(`a${++made}.db`), kept = new Map<string, string>(), url = server.url) {
  const phone = createPhone({ source: nodeSource(path), catalogue: () => catalogue, version: '1' })
  const world = { inUse: true, front: true }
  const onReceived = jest.fn()
  const deps: AccountDeps = {
    storage: { get: async (k) => kept.get(k) ?? null, set: async (k, v) => { kept.set(k, v) }, remove: async (k) => { kept.delete(k) } },
    url, inUse: () => world.inUse, isForeground: () => world.front, onReceived,
  }
  const account = phone.account(deps)
  await account.hydrate()
  phones.push({ account })
  return { path, kept, phone, account, world, onReceived, api: phone.backend({ onHistoryChanged: () => {} }), state: () => account.use.getState() }
}
type P = Awaited<ReturnType<typeof phoneAt>>
const weights = async (p: P) => (await p.api.weightAPI.list()).map((w) => w.weight).sort((a, b) => a - b)
const logOn = (p: P, day: number, weight: number) =>
  p.api.weightAPI.log({ weight, logged_on: `2026-03-0${day}`, logged_at: `2026-03-0${day}T10:00:00.000Z` } as any)
const workout = (name: string) => ({
  name, started_at: '2026-03-04T04:00:00.000Z', duration: 60, exercises: [{ exercise_id: 2, sets: [{ set_number: 1, reps: 8, weight: 50 }] }],
}) as any

it('a person who logged for a while makes an account, and a new phone gets all of it', async () => {
  const me = email()
  const a = await phoneAt()
  await a.phone.start()
  await a.api.userAPI.updateSettings({ weight_unit: 'kg', onboarding_done: true })
  await a.api.workoutAPI.create(workout('Monday'))
  expect(await a.account.register(me, PASSWORD, { consent: true })).toBe(true)
  expect(a.state()).toMatchObject({ session: 'in', email: me, waiting: 0, refused: 0, problem: null, at: expect.any(String) })

  // From nothing: the person is made by the sign-in.
  const b = await phoneAt()
  expect(await b.phone.find()).toBeNull()
  expect(await b.account.signIn(me, PASSWORD)).toBe(true)
  expect(await b.phone.find()).toMatchObject({ inUse: true })
  expect((await b.api.workoutAPI.summaries()).map((w) => w.name)).toEqual(['Monday'])
  expect(await b.api.userAPI.getSettings()).toMatchObject({ weight_unit: 'kg', onboarded_at: expect.any(String) })
  expect([...b.onReceived.mock.calls[0][0]].sort()).toEqual(['settings', 'workout'])
  // Never a server person's session.
  expect([...b.kept.keys()].every((key) => key.startsWith('phone_'))).toBe(true)
})

it('two phones with no signal: both edit, one deletes, and they end alike', async () => {
  const me = email()
  const [a, b] = [await phoneAt(), await phoneAt()]
  await a.account.register(me, PASSWORD)
  const first = await logOn(a, 1, 80)
  const second = await logOn(a, 2, 81)
  await a.account.now()
  await b.account.signIn(me, PASSWORD)

  await server.down()
  expect(await a.account.now()).toBe(false)
  expect(a.state().problem).toBe('signal')
  await a.api.weightAPI.delete(first.id)
  await a.api.weightAPI.delete(second.id)
  await logOn(a, 3, 83)
  const theirs = (await b.api.weightAPI.list()).find((w) => w.weight === 81)!
  await b.api.weightAPI.update(theirs.id, { weight: 82, logged_on: '2026-03-02', logged_at: '2026-03-02T10:00:00.000Z' } as any)
  await logOn(b, 4, 84)
  expect(b.state().waiting).toBeGreaterThan(0)
  await server.up()

  for (const p of [a, b, a]) expect(await p.account.now()).toBe(true)
  // The deletion of 80 stands. That of 81 was made before the other phone's edit, which stands.
  expect(await weights(a)).toEqual([82, 83, 84])
  expect(await weights(b)).toEqual([82, 83, 84])
  expect(a.state()).toMatchObject({ waiting: 0, problem: null })
})

it('the server killed and put back from an older copy: the phones bring it back', async () => {
  const me = email()
  const [a, b] = [await phoneAt(), await phoneAt()]
  await a.account.register(me, PASSWORD)
  await logOn(a, 1, 80)
  await a.account.now()
  const putBack = await server.save()
  await logOn(a, 2, 81)
  await a.account.now()
  await b.account.signIn(me, PASSWORD)
  await logOn(b, 3, 82)
  await b.account.now()
  await putBack()
  for (const p of [b, a, b]) expect(await p.account.now()).toBe(true)
  const c = await phoneAt()
  await c.account.signIn(me, PASSWORD)
  for (const p of [a, b, c]) expect(await weights(p)).toEqual([80, 81, 82])
}, 30_000)

it('the app killed and opened again: the session and what was not sent are still there', async () => {
  const me = email()
  const a = await phoneAt()
  await a.account.register(me, PASSWORD)
  await server.down()
  await logOn(a, 1, 80)
  await a.account.now()
  const again = await phoneAt(a.path, a.kept)
  expect(again.state()).toMatchObject({ session: 'in', email: me, waiting: 1 })
  await server.up()
  expect(await again.account.now()).toBe(true)
  const b = await phoneAt()
  await b.account.signIn(me, PASSWORD)
  expect(await weights(b)).toEqual([80])
})

it('signed out with changes not sent: they stay, go nowhere else, and go with the next sign-in', async () => {
  const [me, other] = [email(), email()]
  const a = await phoneAt()
  await a.account.register(me, PASSWORD)
  await server.down()
  await logOn(a, 1, 80)
  await a.account.signOut()
  await server.up()
  expect(a.state()).toMatchObject({ session: 'none', email: null })
  expect([...a.kept.keys()]).toEqual([])
  expect(await a.account.now()).toBe(false)
  expect(await weights(a)).toEqual([80])

  const o = await phoneAt()
  await o.account.register(other, PASSWORD)
  await expect(a.account.signIn(other, PASSWORD)).rejects.toMatchObject({ name: 'OtherAccountError' })
  expect(a.state().session).toBe('none')
  await o.account.now()
  expect(await weights(o)).toEqual([])

  expect(await a.account.signIn(me, PASSWORD)).toBe(true)
  const b = await phoneAt()
  await b.account.signIn(me, PASSWORD)
  expect(await weights(b)).toEqual([80])

  // Only when the person says so does the data go into the other account.
  await a.account.signOut()
  expect(await a.account.signIn(other, PASSWORD, { adopt: true })).toBe(true)
  await o.account.now()
  expect(await weights(o)).toEqual([80])
})

it('a new account for data that is another account\'s: asks before one is made', async () => {
  const [me, other] = [email(), email()]
  const a = await phoneAt()
  await a.account.register(me, PASSWORD)
  await a.account.signOut()
  await expect(a.account.register(other, PASSWORD)).rejects.toMatchObject({ name: 'OtherAccountError' })
  expect(await a.account.register(other, PASSWORD, undefined, { adopt: true })).toBe(true)
  expect(a.state()).toMatchObject({ session: 'in', email: other })
})

it.each(['sign in', 'delete the account'] as const)('a visit with no answer does not hold up who wants to %s', async (what) => {
  const me = email()
  // Passes everything on, and leaves a visit without an answer while `silent`.
  let silent = false
  let asked = 0
  const line = createServer((req, res) => {
    if (silent && req.url!.endsWith('/sync')) { asked++; return }
    const parts: Buffer[] = []
    req.on('data', (part) => parts.push(part)).on('end', async () => {
      const { authorization } = req.headers
      const answer = await fetch(server.url + req.url, {
        method: req.method, body: parts.length ? Buffer.concat(parts).toString() : undefined,
        headers: { 'Content-Type': 'application/json', ...(authorization && { authorization }) },
      })
      const text = await answer.text()
      res.writeHead(answer.status, { 'Content-Type': 'application/json' }).end(text)
    })
  })
  await new Promise<void>((done) => { line.listen(0, '127.0.0.1', done) })
  try {
    const a = await phoneAt(undefined, undefined, `http://127.0.0.1:${(line.address() as AddressInfo).port}`)
    await a.account.register(me, PASSWORD)
    await logOn(a, 1, 80)
    silent = true
    const visit = a.account.now()
    while (!asked) await new Promise((r) => { setTimeout(r, 5) })
    silent = false
    if (what === 'sign in') expect(await a.account.signIn(me, PASSWORD)).toBe(true)
    else await a.account.deleteAccount(PASSWORD)
    expect(await visit).toBe(false)
    expect((await a.phone.sync.state()).waiting).toBe(what === 'sign in' ? 0 : 1)
  } finally {
    line.closeAllConnections()
    await new Promise((done) => { line.close(done) })
  }
})

it('a session the server ended: says so, keeps logging, and goes on after the same person signs in', async () => {
  const me = email()
  const a = await phoneAt()
  await a.account.register(me, PASSWORD)
  await server.forgetSessions()
  await logOn(a, 1, 80)
  expect(await a.account.now()).toBe(false)
  expect(a.state()).toMatchObject({ session: 'ended', email: me, waiting: 1 })
  const again = await phoneAt(a.path, a.kept)
  expect(again.state()).toMatchObject({ session: 'ended', email: me })
  expect(await again.account.signIn(me, PASSWORD)).toBe(true)
  expect(again.state()).toMatchObject({ session: 'in', waiting: 0 })
})

it('counts what is logged after the session ended, so that nobody is told it is safe', async () => {
  const a = await phoneAt()
  await a.account.register(email(), PASSWORD)
  await server.forgetSessions()
  a.account.opened()
  await a.account.now()
  expect(a.state()).toMatchObject({ session: 'ended', waiting: 0 })
  await logOn(a, 1, 80)
  expect(a.state().waiting).toBe(1)
})

it('signed out while a visit is on its way: the visit leaves no session behind', async () => {
  const a = await phoneAt()
  await a.account.register(email(), PASSWORD)
  // The visit finds its token refused and asks for another while the person signs out.
  a.kept.set('phone_access_token', 'worn out')
  const visit = a.account.now()
  await new Promise((r) => { setTimeout(r, 2) })
  await a.account.signOut()
  await visit
  await new Promise((r) => { setTimeout(r, 50) })
  expect(a.state()).toMatchObject({ session: 'none', email: null })
  expect([...a.kept.keys()]).toEqual([])
})

it('put back from the phone\'s own backup, which has no tokens: asks the same person to sign in', async () => {
  const me = email()
  const a = await phoneAt()
  await a.account.register(me, PASSWORD)
  const back = await phoneAt(a.path, new Map())
  expect(back.state()).toMatchObject({ session: 'ended', email: me })
})

it('a wrong password changes nothing here', async () => {
  const me = email()
  const a = await phoneAt()
  await a.account.register(me, PASSWORD)
  await a.account.signOut()
  const b = await phoneAt()
  await expect(b.account.signIn(me, 'Wrong-pass-1234')).rejects.toMatchObject({ response: { status: 401 } })
  expect(b.state().session).toBe('none')
  expect(await b.phone.find()).toBeNull()
})

it('the account deleted: the data stays on the phone and may go into a new one', async () => {
  const me = email()
  const a = await phoneAt()
  await a.account.register(me, PASSWORD)
  await logOn(a, 1, 80)
  await a.account.now()
  await expect(a.account.deleteAccount('Wrong-pass-1234')).rejects.toMatchObject({ response: { status: 401 } })
  expect(a.state().session).toBe('in')
  await a.account.deleteAccount(PASSWORD)
  expect(a.state().session).toBe('none')
  expect(await a.phone.sync.state()).toMatchObject({ account: null, waiting: 1 })
  expect(await a.account.register(me, PASSWORD)).toBe(true)
  const b = await phoneAt()
  await b.account.signIn(me, PASSWORD)
  expect(await weights(b)).toEqual([80])
})

describe('when a visit is made', () => {
  const settle = async (done: () => boolean) => { for (let i = 0; i < 100 && !done(); i++) await new Promise((r) => { setTimeout(r, 20) })}

  it('goes when the app is closed on a fresh edit, and when it is opened with something waiting', async () => {
    const a = await phoneAt()
    await a.account.register(email(), PASSWORD)
    await logOn(a, 1, 80)
    expect(a.state().waiting).toBe(1)
    a.account.closing()
    await settle(() => a.state().waiting === 0)
    expect(a.state().waiting).toBe(0)

    await server.down()
    await logOn(a, 2, 81)
    a.account.closing()
    await settle(() => a.state().problem !== null)
    expect(a.state().problem).toBe('signal')
    await server.up()
    a.account.opened()
    await settle(() => a.state().waiting === 0)
    expect(a.state()).toMatchObject({ waiting: 0, problem: null })
  })

  it('makes none for a person who is not using the phone, nor right after the last one', async () => {
    const a = await phoneAt()
    await a.account.register(email(), PASSWORD)
    const run = jest.spyOn(a.phone.sync, 'run')
    a.account.opened()
    a.world.inUse = false
    expect(await a.account.now()).toBe(false)
    expect(run).not.toHaveBeenCalled()
  })

  it('several at once are one', async () => {
    const a = await phoneAt()
    await a.account.register(email(), PASSWORD)
    const run = jest.spyOn(a.phone.sync, 'run')
    await Promise.all([a.account.now(), a.account.now(), a.account.now()])
    expect(run).toHaveBeenCalledTimes(1)
  })
})
