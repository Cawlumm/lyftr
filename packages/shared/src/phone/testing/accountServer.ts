import '../marker'
import { spawn, spawnSync, type ChildProcess } from 'child_process'
import { cpSync, mkdirSync, readdirSync, rmSync } from 'fs'
import { createServer } from 'http'
import type { AddressInfo } from 'net'
import { join } from 'path'
import { syncServer } from './syncServer'

// A server over HTTP for the account's tests. With LYFTR_API naming a built server
// (backend/build.sh) the same tests run against that instead of the stand-in here.

export interface AccountServer {
  url: string
  /** Gone from the network, as with no signal or a server killed outright, and back. */
  down(): Promise<void>
  up(): Promise<void>
  /** A copy of all it holds; the answer puts it back, as after a lost disk. */
  save(): Promise<() => Promise<void>>
  /** Ends every session. */
  forgetSessions(): Promise<void>
  /** The next new password is refused with this code after every session has ended, as where the
   *  passwords are kept elsewhere. Only the stand-in here can. */
  refusePassword(code: 'PASSWORD_NOT_CHANGED' | 'PASSWORD_CHANGE_UNSURE'): void
  /** How often a session was renewed. Only the stand-in counts. */
  renewals(): number
  /** What GET /me/grant says from now on; null: a page of a network's gate. Only the stand-in. */
  grant(said: object | null): void
  /** The photos of the stand-in; null with a built server. */
  photos: StandInPhotos | null
  close(): Promise<void>
}

export interface StandInPhotos {
  /** Says so on /info and takes new ones. */
  on: boolean
  /** Off: a server from before there were any. */
  known: boolean
  refuse: [number, string] | null
  loseAnswer: boolean
  asked: string[]
  /** How many one account may have. */
  max: number
  /** What happens before the next list is answered; a throw breaks the line. */
  beforeList: (() => Promise<void>) | null
  /** The account takes no more documents. */
  syncFull: boolean
  /** The ids of an account. */
  of(email: string): string[]
}

async function standIn(): Promise<AccountServer> {
  interface Person { id: number; email: string; password: string; log: ReturnType<typeof syncServer>; photos: Map<string, Buffer> }
  let people: Person[] = []
  let generation = 0
  let ids = 0
  const spent = new Set<string>()
  let refusal = ''
  // The one refresh token the device that asked may still use.
  let spare: { token: string; id: number } | null = null
  let renewed = 0
  let grants: object = {}
  let gate = false
  const photos: StandInPhotos = { on: true, known: true, refuse: null, loseAnswer: false, asked: [], max: 200, beforeList: null, syncFull: false, of: (email) => [...(people.find((p) => p.email === email)?.photos.keys() ?? [])] }
  const http = createServer((req, res) => {
    const parts: Buffer[] = []
    req.on('data', (part) => { parts.push(part) }).on('end', () => {
      const raw = Buffer.concat(parts)
      const body = raw.length && String(req.headers['content-type']).includes('json') ? JSON.parse(raw.toString()) : {}
      const answer = (status: number, value?: object) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(value && JSON.stringify(value)) }
      const refuse = (status: number, code: string) => answer(status, { error: code, code })
      const token = (p: Person) => `${p.id}.${generation}`
      const of = (given: string) => people.find((p) => token(p) === given)
      const session = (p: Person) => answer(200, { data: { token: token(p), refresh_token: token(p), user: { id: p.id, email: p.email } } })
      const path = req.url!.replace('/api/v1', '')
      if (path === '/info') return answer(200, { data: { name: 'lyftr', version: '1', ...(photos.on && { phone_photos: true }) } })
      if (path === '/auth/register') {
        if (people.some((p) => p.email === body.email)) return refuse(409, 'EMAIL_TAKEN')
        people.push({ id: ++ids, email: body.email, password: body.password, log: syncServer(), photos: new Map() })
        return session(people[people.length - 1])
      }
      if (path === '/auth/login') {
        const p = people.find((x) => x.email === body.email && x.password === body.password)
        return p ? session(p) : refuse(401, 'INVALID_CREDENTIALS')
      }
      // Here a token is the address it is for, and a number that makes it another.
      if (path === '/auth/social') {
        if (spent.has(body.id_token)) return refuse(401, 'SOCIAL_SIGN_IN_INVALID')
        const address = body.id_token.split(' ')[0]
        let p = people.find((x) => x.email === address)
        if (!p && !body.consent) return refuse(422, 'CONSENT_REQUIRED')
        if (!p) people.push((p = { id: ++ids, email: address, password: '', log: syncServer(), photos: new Map() }))
        spent.add(body.id_token)
        return session(p)
      }
      if (path === '/auth/logout') return answer(200, { data: {} })
      let me = path === '/auth/refresh' ? of(body.refresh_token) : of((req.headers.authorization ?? '').replace('Bearer ', ''))
      if (!me && path === '/auth/refresh' && spare && body.refresh_token === spare.token) {
        const { id } = spare
        me = people.find((p) => p.id === id)
        spare = null
      }
      if (!me) return refuse(401, 'SESSION_INVALID')
      if (path === '/auth/refresh') { renewed++; return session(me) }
      if (path === '/me/grant') return gate ? answer(200, { ok: true }) : answer(200, { data: grants })
      if (path === '/me/password' && req.method === 'PUT') {
        if (body.current_password !== me.password) return refuse(401, 'WRONG_CURRENT_PASSWORD')
        if (refusal) {
          spare = { token: token(me), id: me.id }
          generation++
          const code = refusal
          refusal = ''
          return refuse(503, code)
        }
        me.password = body.new_password
        return answer(200, { data: { token: token(me), refresh_token: token(me) } })
      }
      if (path === '/me' && req.method === 'DELETE') {
        if (body.social ? body.social.id_token.split(' ')[0] !== me.email : body.current_password !== me.password) return refuse(401, 'INVALID_CREDENTIALS')
        people = people.filter((p) => p !== me)
        return answer(200, { data: { deleted: true, ...(body.social?.provider === 'apple' && { apple_revoked: !!body.social.authorization_code }) } })
      }
      // The built server also ends every other session here.
      if (path === '/me/email' && req.method === 'PUT') {
        if (body.current_password !== me.password) return refuse(401, 'WRONG_CURRENT_PASSWORD')
        me.email = body.email
        return session(me)
      }
      if (path.startsWith('/phone-photos') && photos.known) {
        const [, , id, query] = /^(\/phone-photos)\/?(\w*)(.*)$/.exec(path)!
        photos.asked.push(`${req.method} ${id && 'one'}${query}`)
        if (!id) {
          const first = photos.beforeList
          photos.beforeList = null
          return void (async () => {
            try { await first?.() } catch { return req.socket.destroy() }
            answer(200, { data: { ids: [...me.photos.keys()] } })
          })()
        }
        if (req.method === 'PUT') {
          if (!photos.on) return answer(404)
          if (photos.refuse) return refuse(...photos.refuse)
          if (!me.photos.has(id) && me.photos.size >= photos.max) return refuse(409, 'PHOTO_LIMIT')
          me.photos.set(id, raw)
          // Stored, and the answer never comes.
          if (photos.loseAnswer) { photos.loseAnswer = false; return req.socket.destroy() }
          return answer(200, { data: { id } })
        }
        if (req.method === 'DELETE') { me.photos.delete(id); return answer(200, { data: { deleted: true } }) }
        if (!me.photos.has(id)) return refuse(404, 'PHOTO_NOT_FOUND')
        res.writeHead(200, { 'Content-Type': 'image/jpeg' })
        return res.end('a picture')
      }
      if (path === '/sync' && photos.syncFull && body.docs?.length) return refuse(413, 'SYNC_ACCOUNT_FULL')
      if (path === '/sync') void me.log.send(body).then((data) => (data ? answer(200, { data }) : answer(204)))
      else answer(404)
    })
  })
  const listen = (port: number) => new Promise<void>((done) => { http.listen(port, '127.0.0.1', done) })
  await listen(0)
  const { port } = http.address() as AddressInfo
  const down = () => new Promise<void>((done) => { http.close(() => done()); http.closeAllConnections() })
  return {
    url: `http://127.0.0.1:${port}`,
    down,
    up: () => listen(port),
    save: async () => {
      const held = people.map((p) => ({ p, back: p.log.save(), pictures: new Map(p.photos) }))
      return async () => { people = held.map(({ p, back, pictures }) => { back(); p.log.restored(); p.photos = pictures; return p }) }
    },
    forgetSessions: async () => { generation++ },
    refusePassword: (code) => { refusal = code },
    renewals: () => renewed,
    photos,
    grant: (said) => { gate = said === null; grants = said ?? {} },
    close: async () => { if (http.listening) await down() },
  }
}

async function built(binary: string, dir: string): Promise<AccountServer> {
  const port = 39000 + Math.floor(Math.random() * 900)
  const url = `http://127.0.0.1:${port}`
  const data = join(dir, 'server')
  mkdirSync(data, { recursive: true })
  let secret = 'made-up-secret-for-tests-only-0123456789'
  const env = () => ({
    ...process.env, PORT: String(port), DB_PATH: join(data, 'lyftr.db'), JWT_SECRET: secret, PHONE_SYNC: 'true', PHONE_PHOTOS: 'true', ENV: 'production', REGISTRATION: 'open',
    OEDB_CATALOG_URLS: 'off',
  })
  let child: ChildProcess | null = null
  const up = async () => {
    child = spawn(binary, [], { env: env(), cwd: data, stdio: 'ignore' })
    for (let i = 0; i < 100; i++) {
      if (await fetch(`${url}/api/v1/info`).then((r) => r.ok, () => false)) return
      await new Promise((r) => { setTimeout(r, 100) })
    }
    throw new Error('the server did not start')
  }
  // Killed outright, as a server is when its machine goes.
  const down = () => new Promise<void>((done) => {
    if (!child) return done()
    child.once('exit', () => done())
    child.kill('SIGKILL')
    child = null
  })
  await up()
  return {
    url, up, down,
    save: async () => {
      await down()
      const copy = join(dir, `copy-${Date.now()}`)
      cpSync(data, copy, { recursive: true })
      await up()
      return async () => {
        await down()
        for (const name of readdirSync(data)) rmSync(join(data, name), { recursive: true })
        cpSync(copy, data, { recursive: true })
        const { status } = spawnSync(binary, ['sync-restored'], { env: env(), cwd: data })
        if (status !== 0) throw new Error('sync-restored failed')
        await up()
      }
    },
    forgetSessions: async () => { await down(); secret += '-changed'; await up() },
    refusePassword: () => { throw new Error('only the stand-in can') },
    renewals: () => { throw new Error('only the stand-in counts') },
    photos: null,
    grant: () => { throw new Error('only the stand-in has a shop') },
    close: down,
  }
}

export const accountServer = (dir: string) => (process.env.LYFTR_API ? built(process.env.LYFTR_API, dir) : standIn())
