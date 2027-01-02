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

async function phoneAt(path = temp(`a${++made}.db`), kept = new Map<string, string>(), url = server.url, keychain = { locked: false }) {
  const phone = createPhone({ source: nodeSource(path), catalogue: () => catalogue, version: '1' })
  const world = { inUse: true, front: true }
  const onReceived = jest.fn()
  const deps: AccountDeps = {
    storage: { get: async (k) => { if (keychain.locked) throw new Error('User interaction is not allowed'); return kept.get(k) ?? null }, set: async (k, v) => { kept.set(k, v) }, remove: async (k) => { kept.delete(k) } },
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

it('a new email is the account\'s, and the phone goes on with it, also after it was closed', async () => {
  const me = email()
  const a = await phoneAt()
  await a.account.register(me, PASSWORD)
  await expect(a.account.changeEmail(email(), 'not the password')).rejects.toThrow()
  expect(a.state().email).toBe(me)
  const next = email()
  await a.account.changeEmail(next, PASSWORD)
  expect(a.state()).toMatchObject({ session: 'in', email: next })
  await logOn(a, 1, 80)
  expect(await a.account.now()).toBe(true)
  const again = await phoneAt(a.path, a.kept)
  expect(again.state()).toMatchObject({ session: 'in', email: next })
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
    else await a.account.deleteAccount({ current_password: PASSWORD })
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

it('started while the key store is locked: says nothing of the account, counts what is logged, and sends it once read', async () => {
  const me = email()
  const a = await phoneAt()
  await a.account.register(me, PASSWORD)
  await logOn(a, 1, 80)
  await a.account.now()

  const keychain = { locked: true }
  const woken = await phoneAt(a.path, a.kept, server.url, keychain)
  expect(woken.state()).toMatchObject({ session: 'none', isHydrated: false })
  await logOn(woken, 2, 81)
  expect(woken.state().waiting).toBeGreaterThan(0)

  keychain.locked = false
  await woken.account.hydrate()
  expect(woken.state()).toMatchObject({ session: 'in', email: me, isHydrated: true })
  expect(woken.state().waiting).toBeGreaterThan(0)
  expect(await woken.account.now()).toBe(true)
  expect(woken.state().waiting).toBe(0)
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

it('the account deleted: nobody else is given its data, also in an app stopped before the data was removed', async () => {
  const me = email()
  const a = await phoneAt()
  await a.account.register(me, PASSWORD)
  await logOn(a, 1, 80)
  await a.account.now()
  await expect(a.account.deleteAccount({ current_password: 'Wrong-pass-1234' })).rejects.toMatchObject({ response: { status: 401 } })
  expect(a.state().session).toBe('in')
  await a.account.deleteAccount({ current_password: PASSWORD })
  expect(a.state().session).toBe('none')

  // The app starts anew on what was left there. A new account with the same address is another one.
  const later = await phoneAt(a.path, a.kept)
  const o = await phoneAt()
  await o.account.register(me, PASSWORD)
  await expect(later.account.signIn(me, PASSWORD)).rejects.toMatchObject({ name: 'OtherAccountError' })
  await expect(later.account.register(email(), PASSWORD)).rejects.toMatchObject({ name: 'OtherAccountError' })
  await o.account.now()
  expect(await weights(o)).toEqual([])
})

describe('a deletion without an answer', () => {
  // Between the phone and the server: `delete` says what becomes of the deletion's request.
  const between = async (run: (url: string, line: { delete: 'pass' | 'lose' | 'drop' | 'page' }) => Promise<void>) => {
    const line = { delete: 'pass' as 'pass' | 'lose' | 'drop' | 'page' }
    const http = createServer((req, res) => {
      const parts: Buffer[] = []
      req.on('data', (part) => parts.push(part)).on('end', async () => {
        const how = req.method === 'DELETE' ? line.delete : 'pass'
        if (how === 'drop') return req.socket.destroy()
        if (how === 'page') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<p>Welcome to our network</p>')
        const { authorization } = req.headers
        const answer = await fetch(server.url + req.url, {
          method: req.method, body: Buffer.concat(parts).toString() || undefined,
          headers: { 'Content-Type': 'application/json', ...(authorization && { authorization }) },
        })
        const text = await answer.text()
        if (how === 'lose') return req.socket.destroy()
        res.writeHead(answer.status, { 'Content-Type': 'application/json' }).end(answer.status === 204 ? undefined : text)
      })
    })
    await new Promise<void>((done) => { http.listen(0, '127.0.0.1', done) })
    try {
      await run(`http://127.0.0.1:${(http.address() as AddressInfo).port}`, line)
    } finally {
      http.closeAllConnections()
      await new Promise((done) => { http.close(done) })
    }
  }
  const proof = { current_password: PASSWORD }

  it('that got lost: known after a restart once the session ends, and the data stays', () => between(async (url, line) => {
    const a = await phoneAt(undefined, undefined, url)
    await a.account.register(email(), PASSWORD)
    await logOn(a, 1, 80)
    await a.account.now()
    line.delete = 'lose'
    await expect(a.account.deleteAccount(proof)).rejects.toBeDefined()
    expect(a.state()).toMatchObject({ session: 'in', deleting: true })

    const later = await phoneAt(a.path, a.kept, url)
    expect(later.state()).toMatchObject({ session: 'in', deleting: true })
    await later.account.now()
    expect(later.state()).toMatchObject({ session: 'ended', deleting: true })
    expect(await weights(later)).toEqual([80])
  }))

  it('that never arrived there: the next visit finds the account and the mark goes', () => between(async (url, line) => {
    const a = await phoneAt(undefined, undefined, url)
    await a.account.register(email(), PASSWORD)
    line.delete = 'drop'
    await expect(a.account.deleteAccount(proof)).rejects.toBeDefined()
    expect(a.state().deleting).toBe(true)
    expect(await a.account.now()).toBe(true)
    expect(a.state()).toMatchObject({ session: 'in', deleting: false })
    expect(await a.phone.sync.person()).not.toHaveProperty('deleting')
  }))

  it('a refusal takes the mark away', async () => {
    const a = await phoneAt()
    await a.account.register(email(), PASSWORD)
    await expect(a.account.deleteAccount({ current_password: 'Wrong-pass-1234' })).rejects.toMatchObject({ response: { status: 401 } })
    expect(a.state()).toMatchObject({ session: 'in', deleting: false })
    expect((await phoneAt(a.path, a.kept)).state().deleting).toBe(false)
  })

  it('refused for a session the server ended: nothing was deleted, and it is not said that it may be', async () => {
    const a = await phoneAt()
    await a.account.register(email(), PASSWORD)
    await server.forgetSessions()
    await expect(a.account.deleteAccount(proof)).rejects.toMatchObject({ response: { status: 401 } })
    expect(a.state()).toMatchObject({ session: 'ended', deleting: false })
    expect((await phoneAt(a.path, a.kept)).state().deleting).toBe(false)
  })

  it('asked again after a lost answer, a refused session takes nothing back', () => between(async (url, line) => {
    const a = await phoneAt(undefined, undefined, url)
    await a.account.register(email(), PASSWORD)
    line.delete = 'lose'
    await expect(a.account.deleteAccount(proof)).rejects.toBeDefined()
    line.delete = 'pass'
    await expect(a.account.deleteAccount(proof)).rejects.toBeDefined()
    expect(a.state()).toMatchObject({ session: 'ended', deleting: true })
  }))

  it('a page of a network\'s gate is no deletion', () => between(async (url, line) => {
    const a = await phoneAt(undefined, undefined, url)
    await a.account.register(email(), PASSWORD)
    line.delete = 'page'
    await expect(a.account.deleteAccount(proof)).rejects.toThrow('not an answer')
    expect(a.state().session).toBe('in')
    line.delete = 'pass'
    expect(await a.account.deleteAccount(proof)).toBe(true)
    expect(a.state()).toMatchObject({ session: 'none', deleting: false })
  }))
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

// The stand-in only: a built server believes nobody but the providers.
const alone = process.env.LYFTR_API ? describe.skip : describe

alone('a new password the service could not finish', () => {
  it.each(['PASSWORD_NOT_CHANGED', 'PASSWORD_CHANGE_UNSURE'] as const)('%s: the phone renews its session once and stays signed in', async (code) => {
    const me = email()
    const a = await phoneAt()
    await a.account.register(me, PASSWORD)
    const before = server.renewals()
    server.refusePassword(code)
    await expect(a.account.setPassword('Another-pass-1234', { current_password: PASSWORD })).rejects.toMatchObject({ response: { status: 503, data: { code } } })
    expect(a.state()).toMatchObject({ session: 'in', email: me })
    await logOn(a, 1, 80)
    expect(await a.account.now()).toBe(true)
    expect(a.state()).toMatchObject({ session: 'in', waiting: 0, problem: null })
    expect(server.renewals()).toBe(before + 1)
  })
})
alone('with a provider', () => {
  const proof = (address: string, more: object = {}) => ({ provider: 'apple' as const, id_token: `${address} ${++made}`, nonce: 'n', ...more })

  it('the same proof goes on when the server asked for something, and no session comes of a refusal', async () => {
    const me = email()
    const a = await phoneAt()
    const mine = proof(me)
    await expect(a.account.social(mine)).rejects.toMatchObject({ response: { data: { code: 'CONSENT_REQUIRED' } } })
    expect(a.state().session).toBe('none')
    expect(await a.account.social({ ...mine, consent: true })).toBe(true)
    expect(a.state()).toMatchObject({ session: 'in', email: me })
  })

  it('a proof the server has taken is good again after the question about another account', async () => {
    const [me, other] = [email(), email()]
    const a = await phoneAt()
    await a.account.register(me, PASSWORD)
    await a.account.signOut()
    const theirs = proof(other, { consent: true })
    await expect(a.account.social(theirs)).rejects.toMatchObject({ name: 'OtherAccountError' })
    expect(a.state().session).toBe('none')
    expect(await a.account.social(theirs, { adopt: true })).toBe(true)
    // Used up: signing out forgets the answer.
    await a.account.signOut()
    await expect(a.account.social(theirs)).rejects.toMatchObject({ response: { status: 401 } })
  })

  it('the same after the other account\'s data was erased, which signs out', async () => {
    const [me, other] = [email(), email()]
    const a = await phoneAt()
    await a.account.register(me, PASSWORD)
    await logOn(a, 1, 80)
    await a.account.signOut()
    const theirs = proof(other, { consent: true })
    await expect(a.account.social(theirs)).rejects.toMatchObject({ name: 'OtherAccountError' })
    await a.account.signOut()
    await a.phone.erase()
    expect(await a.account.social(theirs)).toBe(true)
    expect(a.state()).toMatchObject({ session: 'in', email: other })
    expect(await weights(a)).toEqual([])
  })

  it('signed in, but the data did not come: the same proof asks for the data only', async () => {
    const me = email()
    const first = await phoneAt()
    await first.account.social(proof(me, { consent: true }))
    await logOn(first, 1, 80)
    await first.account.now()

    let broken = true
    let signIns = 0
    const line = createServer((req, res) => {
      const parts: Buffer[] = []
      req.on('data', (part) => parts.push(part)).on('end', async () => {
        if (req.url!.endsWith('/auth/social')) signIns++
        if (broken && req.url!.endsWith('/sync')) return res.writeHead(502).end()
        const { authorization } = req.headers
        const answer = await fetch(server.url + req.url, {
          method: req.method, body: Buffer.concat(parts).toString() || undefined,
          headers: { 'Content-Type': 'application/json', ...(authorization && { authorization }) },
        })
        const text = await answer.text()
        res.writeHead(answer.status, { 'Content-Type': 'application/json' }).end(answer.status === 204 ? undefined : text)
      })
    })
    await new Promise<void>((done) => { line.listen(0, '127.0.0.1', done) })
    try {
      const a = await phoneAt(undefined, undefined, `http://127.0.0.1:${(line.address() as AddressInfo).port}`)
      const mine = proof(me)
      expect(await a.account.social(mine)).toBe(false)
      expect(await a.account.social(mine)).toBe(false)
      broken = false
      expect(await a.account.social(mine)).toBe(true)
      expect(await weights(a)).toEqual([80])
      expect(signIns).toBe(1)
    } finally {
      line.closeAllConnections()
      await new Promise((done) => { line.close(done) })
    }
  })

  it.each([[{ authorization_code: 'c' }, true], [{}, false]])('deleting says whether Apple was told: %j', async (more, told) => {
    const me = email()
    const a = await phoneAt()
    await a.account.social(proof(me, { consent: true }))
    expect(await a.account.deleteAccount({ social: proof(me, more) })).toBe(told)
    expect(a.state().session).toBe('none')
  })
})

// The built server has no shop to open.
;(process.env.LYFTR_API ? it.skip : it)('gets a shop_id for a session from before the shop opened, and stays in the same session', async () => {
  const a = await phoneAt()
  await a.account.askGrant()
  expect(a.state().grant).toBeNull()
  await a.account.register(email(), PASSWORD)
  const [renewals, token] = [server.renewals(), a.kept.get('phone_refresh_token')]
  try {
    // Nothing yet, a gate's page, no network: what is there stays.
    for (const say of [() => server.grant({}), () => server.grant(null), () => server.down()]) {
      await say()
      await a.account.askGrant()
      expect(a.state()).toMatchObject({ session: 'in', grant: {} })
    }
    await server.up()
    server.grant({ shop_id: 'SHOP-A', free_limits: { programs: 3 } })
    await a.account.askGrant()
    expect(a.state().grant).toEqual({ shop_id: 'SHOP-A', free_limits: { programs: 3 } })
    expect([server.renewals(), a.kept.get('phone_refresh_token')]).toEqual([renewals, token])
    expect((await phoneAt(a.path, a.kept)).state().grant).toEqual({ shop_id: 'SHOP-A', free_limits: { programs: 3 } })
    // An answer that comes after the sign-out is nobody's.
    const late = a.account.askGrant()
    await a.account.signOut()
    await late
    expect(a.state().grant).toBeNull()
  } finally { server.grant({}) }
})
