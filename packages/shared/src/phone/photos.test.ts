import type { AccountDeps } from '../backend'
import { createPhone } from './client'
import { attach, type PhotoBox, type PhotoFiles } from './photos'
import { Store } from './store'
import { accountServer, type AccountServer } from './testing/accountServer'
import { catalogue } from './testing/catalogue'
import { nodeSource } from './testing/nodeDriver'
import { tempDir } from './testing/temp'

// Photos of own exercises on whole phones with an account. LYFTR_API runs the tests that look only
// from the phones against a built server too (account.test.ts).
const temp = tempDir()
let server: AccountServer
let made = 0
beforeEach(async () => { server = await accountServer(temp(`server${++made}`)) }, 30_000)
const phones: { account: { signOut: () => Promise<void> } }[] = []
afterEach(async () => { for (const p of phones.splice(0)) await p.account.signOut(); await server.close() })

// 8x8 and grey, a real one: a built server decodes it.
const JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDACgcHiMeGSgjISMtKygwPGRBPDc3PHtYXUlkkYCZlo+AjIqgtObDoKrarYqMyP/L2u71////m8H////6/+b9//j/wAALCAAIAAgBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AP//Z'
const PASSWORD = 'Made-up-pass-1234'
const email = () => `p${++made}-${Date.now()}@lyftr.local`
const picked = { uri: 'file:///picked.jpg', name: 'photo.jpg', type: 'image/jpeg' }

// The app's folder of files, in memory.
function folder() {
  const held = new Map<string, unknown>()
  const at = (id: string, size: string) => `${id} ${size}`
  const files: PhotoFiles = {
    add: async (id, file) => { held.set(at(id, 'full'), file); held.set(at(id, 'thumb'), file) },
    keep: async (id, size, data) => { held.set(at(id, size), data) },
    find: async (id, size) => (held.has(at(id, size)) ? `file:///${id}-${size}.jpg` : null),
    part: () => new Blob([Buffer.from(JPEG, 'base64')], { type: 'image/jpeg' }),
    remove: async (id) => { held.delete(at(id, 'full')); held.delete(at(id, 'thumb')) },
    ids: async () => [...new Set([...held.keys()].map((k) => k.split(' ')[0]))],
    clear: async () => { held.clear() },
  }
  return { held, files }
}

async function phoneAt(path = temp(`f${++made}.db`), kept = new Map<string, string>(), { held, files } = folder()) {
  const phone = createPhone({ source: nodeSource(path), catalogue: () => catalogue, version: '1', photoFiles: files })
  const deps: AccountDeps = {
    storage: { get: async (k) => kept.get(k) ?? null, set: async (k, v) => { kept.set(k, v) }, remove: async (k) => { kept.delete(k) } },
    url: server.url, inUse: () => true, isForeground: () => true, onReceived: () => {},
  }
  const account = phone.account(deps)
  await account.hydrate()
  phones.push({ account })
  const api = phone.backend({ onHistoryChanged: () => {} })
  return {
    path, kept, phone, account, api, held, files, state: () => account.use.getState(),
    mine: async (name = 'Yoke') => (await api.exerciseAPI.list({ mine: true, limit: 50 })).find((e) => e.name === name)!,
  }
}
type P = Awaited<ReturnType<typeof phoneAt>>
const yoke = (p: P, name = 'Yoke') => p.api.exerciseAPI.create({ name, muscle_group: 'chest', equipment: 'other', category: 'strength', tracking_type: 'time' })
const signedUp = async (me = email()) => {
  const p = await phoneAt()
  await p.account.register(me, PASSWORD, { consent: true })
  await p.account.now()
  return { p, me }
}
const withPhoto = async () => {
  const { p, me } = await signedUp()
  const e = await p.api.exerciseAPI.uploadPhoto((await yoke(p)).id, picked)
  await p.account.now()
  return { p, me, e }
}
const second = async (me: string) => {
  const p = await phoneAt()
  expect(await p.account.signIn(me, PASSWORD)).toBe(true)
  return p
}
const box = (p: P) => p.phone.photos as PhotoBox
const there = (me: string) => server.photos!.of(me)
const fake = process.env.LYFTR_API ? it.skip : it

it('a photo shows at once, goes up, and another phone gets it when it is asked for', async () => {
  const { p, me } = await signedUp()
  const e = await p.api.exerciseAPI.uploadPhoto((await yoke(p)).id, picked)
  expect(e.photo_id).toMatch(/^[0-9a-f]{32}$/)
  expect(await p.api.exerciseAPI.photo(e.id, 'thumb', e.photo_id!)).toBe(`file:///${e.photo_id}-thumb.jpg`)
  await p.account.now()
  expect(p.state()).toMatchObject({ waiting: 0, photos: 0, problem: null })

  const b = await second(me)
  const same = await b.mine()
  expect(same.photo_id).toBe(e.photo_id)
  expect(b.held.size).toBe(0)
  expect(await b.api.exerciseAPI.photo(same.id, 'thumb', same.photo_id!)).toBe(`file:///${e.photo_id}-thumb.jpg`)
  // Only the small one came, and from now on without a signal.
  expect([...b.held.keys()]).toEqual([`${e.photo_id} thumb`])
  await server.down()
  expect(await b.api.exerciseAPI.photo(same.id, 'thumb', same.photo_id!)).toBe(`file:///${e.photo_id}-thumb.jpg`)
  await expect(b.api.exerciseAPI.photo(same.id, 'full', same.photo_id!)).rejects.toBeTruthy()
  await server.up()
})

it('without a signal it waits, is counted, outlives the app, and goes by itself', async () => {
  const { p, me } = await signedUp()
  const { id } = await yoke(p)
  await p.account.now()
  await server.down()
  const e = await p.api.exerciseAPI.uploadPhoto(id, picked)
  expect((await p.mine()).photo_id).toBe(e.photo_id)
  await p.account.now()
  expect(p.state()).toMatchObject({ problem: 'signal', waiting: 2, photos: 1 })
  const again = await phoneAt(p.path, p.kept, { held: p.held, files: p.files })
  expect(again.state()).toMatchObject({ waiting: 2, photos: 1, photosOn: true })
  await server.up()
  await again.account.now()
  expect(again.state()).toMatchObject({ problem: null, waiting: 0, photos: 0 })
  const b = await second(me)
  expect(await b.api.exerciseAPI.photo(id, 'full', e.photo_id!)).toContain(e.photo_id!)
})

fake('a replaced photo is gone everywhere, and so is a removed one', async () => {
  const { p, me, e } = await withPhoto()
  expect(there(me)).toEqual([e.photo_id])
  const b = await second(me)
  await b.api.exerciseAPI.photo((await b.mine()).id, 'full', e.photo_id!)

  const next = await p.api.exerciseAPI.uploadPhoto(e.id, picked)
  await p.account.now()
  expect(there(me)).toEqual([next.photo_id])
  expect(await p.files.ids()).toEqual([next.photo_id])
  await b.account.now()
  expect((await b.mine()).photo_id).toBe(next.photo_id)
  expect(await b.files.ids()).toEqual([])

  expect((await b.api.exerciseAPI.deletePhoto((await b.mine()).id)).photo_id).toBeUndefined()
  await b.account.now()
  expect(there(me)).toEqual([])
  await p.account.now()
  expect((await p.mine()).photo_id).toBeUndefined()
  expect(p.held.size).toBe(0)
})

fake('a photo that arrives while this phone looks what nobody names is left alone', async () => {
  const { p, me, e } = await withPhoto()
  await yoke(p, 'Sled')
  await p.account.now()
  const b = await second(me)
  await b.account.now()
  let arrived = ''
  server.photos!.beforeList = async () => {
    arrived = (await b.api.exerciseAPI.uploadPhoto((await b.mine('Sled')).id, picked)).photo_id!
    await b.account.now()
  }
  const next = await p.api.exerciseAPI.uploadPhoto(e.id, picked)
  await p.account.now()
  expect(arrived).not.toBe('')
  expect(there(me).sort()).toEqual([arrived, next.photo_id].sort())
  expect((await p.mine('Sled')).photo_id).toBe(arrived)
})

fake('a photo waits for its document', async () => {
  const { p } = await signedUp()
  const e = await yoke(p)
  await p.account.now()
  server.photos!.asked = []
  await p.api.exerciseAPI.uploadPhoto(e.id, picked)
  await box(p).step(async () => {})
  expect(server.photos!.asked.filter((a) => a.startsWith('PUT'))).toEqual([])
  await p.account.now()
  expect(server.photos!.asked.filter((a) => a.startsWith('PUT'))).toHaveLength(1)
})

fake('nothing is removed while the account does not take what changed here', async () => {
  const { p, me, e } = await withPhoto()
  const b = await second(me)
  server.photos!.beforeList = async () => {
    await p.api.exerciseAPI.uploadPhoto(e.id, picked)
    server.photos!.syncFull = true
  }
  // Something to tidy, and the document of the new photo then refused.
  const sled = await yoke(p, 'Sled')
  await p.api.exerciseAPI.uploadPhoto(sled.id, picked)
  await p.account.now()
  expect(there(me)).toContain(e.photo_id)
  await b.account.now()
  expect(await b.api.exerciseAPI.photo(0, 'full', e.photo_id!)).toContain(e.photo_id!)

  server.photos!.syncFull = false
  await p.account.now()
  await p.account.now()
  expect(there(me).sort()).toEqual([(await p.mine()).photo_id, (await p.mine('Sled')).photo_id].sort())
})

it('nothing is removed on the word of a phone with something unsent, a removal too', async () => {
  const { p, e } = await withPhoto()
  const removed: string[] = []
  box(p).connect({ list: async () => [e.photo_id!], send: async () => {}, get: async () => new Blob([]), remove: async (id) => { removed.push(id) } })
  await p.api.exerciseAPI.deletePhoto(e.id)
  await box(p).step(async () => {})
  expect(removed).toEqual([])
})

fake('the photo of an exercise that is not here yet is left alone', async () => {
  const { p, me } = await signedUp()
  const id = 'a'.repeat(32)
  await p.files.add(id, picked)
  await new Store(nodeSource(p.path)).write((tx) => attach(tx, 'an-exercise-on-its-way', id))
  await p.account.now()
  expect(there(me)).toEqual([id])
  expect(await p.files.ids()).toEqual([id])
})

it('a picture being added is not swept away, and one that was refused leaves no file', async () => {
  const { p } = await signedUp()
  let go = () => {}
  const adding = box(p).adding('b'.repeat(32), picked, () => new Promise<void>((done) => { go = done }))
  await new Promise((r) => { setTimeout(r, 20) })
  await p.account.now()
  expect(await p.files.ids()).toEqual(['b'.repeat(32)])
  go()
  await adding
  await p.account.now()
  expect(await p.files.ids()).toEqual([])
  const no = Object.assign(new Error('no'), { response: { status: 422 } })
  await expect(box(p).adding('c'.repeat(32), picked, async () => { throw no })).rejects.toBe(no)
  expect(await p.files.ids()).toEqual([])
})

fake('two phones give one exercise a photo: the later stands, the other leaves nothing behind', async () => {
  const { p, me } = await signedUp()
  await yoke(p)
  await p.account.now()
  const b = await second(me)
  await b.account.now()
  await p.api.exerciseAPI.uploadPhoto((await p.mine()).id, picked)
  await new Promise((r) => { setTimeout(r, 5) })
  const later = await b.api.exerciseAPI.uploadPhoto((await b.mine()).id, picked)
  for (const x of [b, p, b, p]) await x.account.now()
  expect((await p.mine()).photo_id).toBe(later.photo_id)
  expect(there(me)).toEqual([later.photo_id])
})

fake('the answer to an upload got lost and the photo is removed meanwhile: it goes from the account too', async () => {
  const { p, me } = await signedUp()
  const e = await yoke(p)
  await p.account.now()
  server.photos!.loseAnswer = true
  await p.api.exerciseAPI.uploadPhoto(e.id, picked)
  await p.account.now()
  expect(there(me)).toHaveLength(1)
  expect(p.state()).toMatchObject({ photos: 1, waiting: 1, problem: null })
  await p.api.exerciseAPI.deletePhoto(e.id)
  await p.account.now()
  expect(there(me)).toEqual([])
  expect(p.state()).toMatchObject({ photos: 0, waiting: 0, problem: null })
})

fake('the same when the phone could not look afterwards either', async () => {
  const { p, me } = await signedUp()
  const e = await yoke(p)
  await p.account.now()
  server.photos!.loseAnswer = true
  server.photos!.beforeList = async () => { throw new Error('the line went') }
  await p.api.exerciseAPI.uploadPhoto(e.id, picked)
  await p.account.now()
  expect(there(me)).toHaveLength(1)
  await p.api.exerciseAPI.deletePhoto(e.id)
  await p.account.now()
  expect(there(me)).toEqual([])
})

fake('a photo that arrived, and was removed before the phone could look, is removed there too', async () => {
  const { p, me } = await signedUp()
  const e = await yoke(p)
  await p.account.now()
  server.photos!.beforeList = async () => { throw new Error('the line went') }
  await p.api.exerciseAPI.uploadPhoto(e.id, picked)
  await p.account.now()
  expect(there(me)).toHaveLength(1)
  expect(p.state().photos).toBe(0)
  await p.api.exerciseAPI.deletePhoto(e.id)
  await p.account.now()
  expect(there(me)).toEqual([])
})

fake('an older app that edits the exercise does not lose its photo', async () => {
  const { p, me, e } = await withPhoto()
  const old = await second(me)
  // As an app from before photos writes it: the whole exercise anew, from what it knows.
  await new Store(nodeSource(old.path)).write(async (tx) => {
    const [doc] = await tx.list<any>('exercise')
    const { name: _, ...rest } = doc.body
    await tx.put({ kind: 'exercise', uid: doc.uid, body: { ...rest, name: 'Yoke walk' } })
  })
  await old.account.now()
  await p.account.now()
  expect((await p.mine('Yoke walk')).photo_id).toBe(e.photo_id)
  expect(there(me)).toEqual([e.photo_id])
})

fake('an exercise deleted for good takes its photo along', async () => {
  const { p, me, e } = await withPhoto()
  await new Store(nodeSource(p.path)).write(async (tx) => { await tx.delete((await tx.byNumber('exercise', e.id))!.uid) })
  await p.account.now()
  expect(there(me)).toEqual([])
  expect(p.held.size).toBe(0)
})

it('an archived exercise keeps its photo, also in a workout that has it', async () => {
  const { p, e } = await withPhoto()
  await p.api.workoutAPI.create({ name: 'W', started_at: '2026-03-04T04:00:00.000Z', exercises: [{ exercise_id: e.id, sets: [{ set_number: 1, duration: 30 }] }] } as never)
  expect((await p.api.exerciseAPI.archive(e.id)).photo_id).toBe(e.photo_id)
  await p.account.now()
  expect((await p.api.workoutAPI.list())[0].exercises![0].exercise!.photo_id).toBe(e.photo_id)
  await p.api.exerciseAPI.deletePhoto(e.id)
  expect((await p.api.workoutAPI.list())[0].exercises![0].exercise!.photo_id).toBeUndefined()
})

fake('the account put back from an older copy gets the photo again from a phone that has it', async () => {
  const { p, me } = await signedUp()
  const { id } = await yoke(p)
  await p.account.now()
  const putBack = await server.save()
  const e = await p.api.exerciseAPI.uploadPhoto(id, picked)
  await p.account.now()
  await putBack()
  expect(there(me)).toEqual([])
  await p.account.now()
  expect(there(me)).toEqual([e.photo_id])
})

fake('a service without photos: the option is hidden and nothing else changes', async () => {
  Object.assign(server.photos!, { on: false, known: false })
  const { p } = await signedUp()
  const e = await yoke(p)
  expect(await p.account.now()).toBe(true)
  expect(p.phone.info.custom_exercise_photos).toBe(false)
  await expect(p.api.exerciseAPI.uploadPhoto(e.id, picked)).rejects.toMatchObject({ response: { status: 501 } })
  expect(p.held.size).toBe(0)
  expect(p.state()).toMatchObject({ problem: null, waiting: 0, photosOn: false })
})

fake('photos switched off later: what is there shows, and can still be removed', async () => {
  const { p, me, e } = await withPhoto()
  server.photos!.on = false
  const b = await second(me)
  await b.account.now()
  expect(b.phone.info.custom_exercise_photos).toBe(false)
  expect(await b.api.exerciseAPI.photo(0, 'full', e.photo_id!)).toContain(e.photo_id!)
  await b.api.exerciseAPI.deletePhoto((await b.mine()).id)
  await b.account.now()
  expect(there(me)).toEqual([])
  void p
})

fake('a photo the service will not take is counted and not sent again by itself; for today no more waits', async () => {
  const { p, me } = await signedUp()
  const e = await yoke(p)
  server.photos!.refuse = [409, 'PHOTO_LIMIT']
  await p.api.exerciseAPI.uploadPhoto(e.id, picked)
  await p.account.now()
  expect(p.state()).toMatchObject({ photos: 1, photosRefused: 1, refused: 1, waiting: 0, problem: null })
  server.photos!.refuse = null
  await p.account.now() // the person asks
  expect(p.state()).toMatchObject({ photos: 0, refused: 0 })
  expect(there(me)).toHaveLength(1)

  server.photos!.refuse = [429, 'RATE_LIMITED']
  await p.api.exerciseAPI.uploadPhoto(e.id, picked)
  expect(await p.account.now()).toBe(true)
  expect(p.state()).toMatchObject({ photos: 1, waiting: 1, problem: null })
})

fake('a photo there was no room for goes by itself once another one is removed', async () => {
  const { p, me, e } = await withPhoto()
  const sled = await yoke(p, 'Sled')
  server.photos!.refuse = [409, 'PHOTO_LIMIT']
  const { photo_id } = await p.api.exerciseAPI.uploadPhoto(sled.id, picked)
  await p.account.now()
  expect(p.state().photosRefused).toBe(1)
  server.photos!.refuse = null
  await p.api.exerciseAPI.deletePhoto(e.id)
  // Nobody asks: the visit the edit brings about, after five seconds.
  for (let i = 0; i < 90 && there(me)[0] !== photo_id; i++) await new Promise((r) => { setTimeout(r, 100) })
  expect(there(me)).toEqual([photo_id])
  expect(p.state()).toMatchObject({ photos: 0, photosRefused: 0 })
}, 15_000)

fake('in a full account a photo can still be replaced', async () => {
  const { p, me, e } = await withPhoto()
  server.photos!.max = 1
  const next = await p.api.exerciseAPI.uploadPhoto(e.id, picked)
  await p.account.now()
  expect(there(me)).toEqual([next.photo_id])
  expect(p.state()).toMatchObject({ photos: 0, photosRefused: 0 })
})

fake('a picture that cannot be read is not sent again by itself', async () => {
  const { p } = await signedUp()
  const e = await yoke(p)
  server.photos!.refuse = [422, 'PHOTO_INVALID']
  await p.api.exerciseAPI.uploadPhoto(e.id, picked)
  await p.account.now()
  server.photos!.asked = []
  await box(p).step(async () => {})
  expect(server.photos!.asked.filter((a) => a.startsWith('PUT'))).toEqual([])
  expect(p.state().photosRefused).toBe(1)
})

fake('a photo that cannot go keeps no workout from the account', async () => {
  const { p, me } = await signedUp()
  const e = await yoke(p)
  server.photos!.refuse = [503, 'PHOTO_BUSY']
  await p.api.exerciseAPI.uploadPhoto(e.id, picked)
  await p.account.now()
  await p.api.workoutAPI.create({ name: 'After it', started_at: '2026-03-04T04:00:00.000Z', exercises: [{ exercise_id: e.id, sets: [{ set_number: 1, duration: 30 }] }] } as never)
  p.account.closing()
  await new Promise((r) => { setTimeout(r, 300) })
  const b = await second(me)
  expect((await b.api.workoutAPI.list()).map((w) => w.name)).toEqual(['After it'])
})

fake('photos switched off with one waiting: it is said to be here alone, and nothing waits for it', async () => {
  const { p } = await signedUp()
  const e = await yoke(p)
  server.photos!.refuse = [503, 'PHOTO_BUSY']
  await p.api.exerciseAPI.uploadPhoto(e.id, picked)
  await p.account.now()
  expect(p.state()).toMatchObject({ waiting: 1, photosRefused: 0 })
  p.phone.photos.allow(false)
  expect(await p.phone.photos.waiting()).toEqual({ waiting: 0, refused: 1 })
})

fake('an older server, for somebody who had photos', async () => {
  const { p } = await withPhoto()
  Object.assign(server.photos!, { on: false, known: false })
  p.phone.photos.allow(false)
  await p.api.exerciseAPI.deletePhoto((await p.mine()).id)
  await expect(box(p).step(async () => {})).resolves.toBeUndefined()
})

it('erasing the phone takes the files, and what was on its way is not kept after it', async () => {
  const { p, me, e } = await withPhoto()
  const b = await second(me)
  const coming = b.api.exerciseAPI.photo(0, 'full', e.photo_id!)
  await b.phone.erase()
  await expect(coming).rejects.toBeTruthy()
  expect(b.held.size).toBe(0)
  await p.phone.erase()
  expect(p.held.size).toBe(0)
})

it('a backup file names the photo and holds no picture; a name that is none is not followed', async () => {
  const { p, e } = await withPhoto()
  const file = await p.phone.backup.write()
  expect(file).toContain(e.photo_id)
  const b = await phoneAt()
  await b.phone.backup.load(await b.phone.backup.read(file))
  expect((await b.mine()).photo_id).toBe(e.photo_id)
  await expect(b.api.exerciseAPI.photo(0, 'full', e.photo_id!)).rejects.toBeTruthy()
  const c = await phoneAt()
  await c.phone.backup.load(await c.phone.backup.read(file.split(e.photo_id!).join('../../lyftr')))
  expect((await c.mine()).photo_id).toBeUndefined()
})
