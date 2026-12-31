import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { BackupFileError, fromFile, type BackupReason } from './backupFile'
import { createPhone } from './client'
import { Store } from './store'
import { catalogue } from './testing/catalogue'
import { nodeSource } from './testing/nodeDriver'
import { tempDir } from './testing/temp'

const temp = tempDir()

const phoneAt = (path: string, at = '2026-03-04T05:06:07.000Z', list = catalogue) => {
  const clock = { at }
  // A made-up outside food database: no test reaches out.
  const fetch = async () => ({
    status: 200,
    text: async () => JSON.stringify({ status: 'success', product: { code: '40000001', product_name: 'Rusk', nutriments: { 'energy-kcal_100g': 400 } } }),
  })
  const phone = createPhone({ source: nodeSource(path), catalogue: () => list, version: '9.9.9', now: () => new Date(clock.at), fetch })
  return { path, clock, phone, api: phone.backend({ onHistoryChanged: () => {} }) }
}
type Phone = ReturnType<typeof phoneAt>

const started = async (at?: string) => {
  const p = phoneAt(temp('a.db'), at)
  await p.phone.start()
  return p
}

const CLIENT = '11111111-1111-4111-8111-111111111111'

/** A little of everything a person can make. */
async function filled(): Promise<Phone> {
  const p = await started()
  const { api } = p
  await api.userAPI.updateSettings({ weight_unit: 'kg', display_name: 'Sam', calorie_target: 2400, onboarding_done: true })
  const mine = await api.exerciseAPI.create({ name: 'Wall Sit', muscle_group: 'quadriceps', equipment: 'body-only', category: 'strength', tracking_type: 'time', instructions: ['Sit on nothing.'] })
  await api.exerciseAPI.setTrackingType(1, 'reps')
  const program = await api.programAPI.create({
    name: 'Push', notes: 'mine',
    days: [{ name: 'A', is_rest_day: false, exercises: [
      { exercise_id: 2, superset_group: 1, sets: [{ set_number: 1, target_reps: 8, target_weight: 50 }] },
      { exercise_id: mine.id, superset_group: 1, sets: [{ set_number: 1, target_duration: 30 }] },
      { exercise_id: 4, sets: [{ set_number: 1, target_reps: 5, target_weight: 100 }] },
    ] }],
  } as never)
  const day = program.days![0]
  await api.programAPI.removeExercise(program.id, day.id!, day.exercises![2].id!)
  await api.workoutAPI.create({
    name: 'Monday', client_id: CLIENT, duration: 1800, started_at: '2026-03-02T17:00:00+01:00', tz_offset_minutes: 60,
    program_id: program.id, program_day_id: day.id,
    exercises: [{ exercise_id: 2, superset_group: 1, sets: [{ set_number: 1, reps: 10, weight: 55, rpe: 8 }, { set_number: 2, reps: 9, weight: 55, is_warmup: true }] },
      { exercise_id: mine.id, superset_group: 1, sets: [{ set_number: 1, duration: 45 }] }],
  } as never)
  const gone = await api.workoutAPI.create({ name: 'Mistake', client_id: '22222222-2222-4222-8222-222222222222', started_at: '2026-03-03T10:00:00Z', exercises: [] } as never)
  await api.workoutAPI.delete(gone.id)
  await api.weightAPI.log({ weight: 180.5, logged_at: '2026-03-02T07:00:00Z', logged_on: '2026-03-02', client_id: '33333333-3333-4333-8333-333333333333' } as never)
  const old = await api.weightAPI.log({ weight: 181, logged_at: '2026-03-01T07:00:00Z', logged_on: '2026-03-01', client_id: '44444444-4444-4444-8444-444444444444' } as never)
  await api.weightAPI.delete(old.id)
  return p
}

// Kinds no screen writes yet: a backup takes whatever documents there are.
const addFood = (p: Phone) => new Store(nodeSource(p.path), { now: () => new Date(p.clock.at) }).write(async (tx) => {
  await tx.put({
    kind: 'food', uid: '55555555-5555-4555-8555-555555555555', day: '2026-03-02', at: '2026-03-02T12:00:00Z',
    body: { name: 'Oats', meal: 'breakfast', calories: 300, protein: 10, carbs: 50, fat: 5, servings: 1, logged_at: '2026-03-02T12:00:00Z', logged_on: '2026-03-02', tz_offset_minutes: 0 },
  })
  await tx.put({ kind: 'favourite', uid: 'fav-1', body: { name: 'Oats', brand: '', calories: 300, protein: 10, carbs: 50, fat: 5 } })
  await tx.put({ kind: 'own_food', uid: 'own-1', at: '2026-03-02T12:00:00Z', body: { name: 'Soup', brand: '', calories: 100, protein: 1, carbs: 2, fat: 3, used_at: '2026-03-02T12:00:00Z' } })
  await tx.put({ kind: 'own_food', uid: 'own-2', body: { name: 'soup', brand: '', calories: 90, protein: 1, carbs: 2, fat: 3, used_at: '2026-03-02T13:00:00Z' } })
})

// What a phone holds, numbers aside: they are each phone's own.
const holds = async (p: Phone) => {
  const docs = await new Store(nodeSource(p.path)).read((tx) => tx.every())
  const bare = (v: unknown): unknown => JSON.parse(JSON.stringify(v), (key, value) =>
    (['id', 'program_id', 'program_day_id', 'removed_with'].includes(key) ? undefined : value))
  // A deleted one is a mark: its day and time are not carried.
  return docs.map((d) => ({ kind: d.kind, uid: d.uid, ...(d.deleted_at ? { deleted: true } : { day: d.day, at: d.at, deleted: false, body: bare(d.body) }) }))
    .sort((a, b) => a.uid.localeCompare(b.uid))
}

const load = async (p: Phone, text: string, opts?: { bringBackDeleted?: boolean }) =>
  p.phone.backup.load(await p.phone.backup.read(text), opts)

const kinds = (docs: { kind: string; deleted: boolean }[]) =>
  docs.filter((d) => !d.deleted).reduce<Record<string, number>>((n, d) => ({ ...n, [d.kind]: (n[d.kind] ?? 0) + 1 }), {})

describe('a suggested target nobody has answered', () => {
  const start = async (p: Phone) => {
    await p.phone.start()
    const g = await p.api.programAPI.create({ name: 'P', days: [{ name: 'A', exercises: [{ exercise_id: 2, sets: [{ target_reps: 8, target_weight: 50 }] }] }] } as never)
    const day = g.days![0]
    await p.api.workoutAPI.create({
      name: 'W', started_at: '2026-03-03T10:00:00Z', program_id: g.id, program_day_id: day.id,
      exercises: [{ exercise_id: 2, sets: [{ reps: 8, weight: 60, program_set_id: day.exercises![0].sets[0].id }] }],
    } as never)
    return JSON.parse(await p.phone.backup.write())
  }
  const into = async (file: object) => {
    const p = phoneAt(temp('b.db'))
    await load(p, JSON.stringify(file))
    await p.phone.start()
    return { set: (await p.api.programAPI.list())[0].days![0].exercises![0].sets[0], workouts: await p.api.workoutAPI.list() }
  }

  it('goes through a file', async () => {
    expect((await into(await start(phoneAt(temp('a.db'))))).set).toMatchObject({ target_weight: 50, suggested_weight: 60 })
  })

  it('is left out where it cannot be read, and its workout stays', async () => {
    const file = await start(phoneAt(temp('a.db')))
    for (const offers of ['x', [null, 5, { set: 'a' }], [{ ...file.workouts[0].offers[0], weight: 'x' }]]) {
      const { set, workouts } = await into({ ...file, workouts: [{ ...file.workouts[0], offers }] })
      expect(set).not.toHaveProperty('suggested_weight')
      expect(workouts).toHaveLength(1)
    }
  })

  it('comes from an older file, which has it in the program', async () => {
    const file = await start(phoneAt(temp('a.db')))
    delete file.workouts[0].offers
    Object.assign(file.programs[0].days[0].exercises[0].sets[0], { suggested_weight: 55, suggested_reps: 8 })
    expect((await into(file)).set).toMatchObject({ suggested_weight: 55 })
  })
})

describe('planned numbers and pauses', () => {
  const week = (day: string) => ({ kind: 'week_number', uid: `week-number-${day}`, day, body: { days: 4 } }) as const
  const plan = (p: Phone, day: string) => new Store(nodeSource(p.path)).write((tx) => tx.put(week(day)))

  it('go through a file, and a number alone leaves a phone empty', async () => {
    const p = await filled()
    await p.phone.weeks.savePause({ from: '2026-01-05' })
    await p.phone.weeks.savePause({ from: '2026-02-02', to: '2026-02-09' })
    await plan(p, '2026-03-02')
    const text = await p.phone.backup.write()
    expect(JSON.parse(text)).toMatchObject({ week_numbers: [{ days: 4 }], pauses: [{ to: null }, { to: '2026-02-09' }] })
    const next = phoneAt(temp('b.db'))
    await next.phone.start()
    await plan(next, '2026-02-23')
    await load(next, text)
    expect(await next.phone.weeks.held()).toEqual({
      numbers: [{ week: '2026-02-23', days: 4 }, { week: '2026-03-02', days: 4 }],
      pauses: [{ uid: expect.any(String), from: '2026-01-05' }, { uid: expect.any(String), from: '2026-02-02', to: '2026-02-09' }],
    })
    expect(await next.api.userAPI.getSettings()).toMatchObject({ display_name: 'Sam' })
  })

  it('are left out where they cannot be counted with, and may be missing', async () => {
    const file = JSON.parse(await (await filled()).phone.backup.write())
    const bad = {
      ...file,
      week_numbers: [{ uid: 'a', phone_day: '2026-03-03', days: 3 }, { uid: 'b', phone_day: '2026-03-02', days: 9 }],
      pauses: [{ uid: 'c', phone_day: '2026-03-02', to: '2026-03-01' }],
    }
    expect((await phoneAt(temp('b.db')).phone.backup.read(JSON.stringify(bad))).leftOut).toBe(3)
    const { week_numbers: _, pauses: __, ...older } = file
    expect((await phoneAt(temp('c.db')).phone.backup.read(JSON.stringify(older))).leftOut).toBe(0)
  })
})

it('a loaded file whose program was deleted links its workouts at once', async () => {
  const p = await filled()
  await p.api.programAPI.delete((await p.api.programAPI.list())[0].id)
  const next = phoneAt(temp('b.db'))
  await load(next, await p.phone.backup.write())
  await next.phone.start()
  expect((await next.api.workoutAPI.summaries())[0].program_id).toEqual(expect.any(Number))
})

describe('round trip', () => {
  it('a new phone holds what the old one held, ids and all, deleted things included', async () => {
    const old = await filled()
    await addFood(old)
    const text = await old.phone.backup.write()

    const next = phoneAt(temp('b.db'), '2026-04-01T00:00:00.000Z')
    const preview = await next.phone.backup.read(text)
    expect(preview).toMatchObject({ leftOut: 0, deletedHere: 0, exportedAt: '2026-03-04T05:06:07.000Z' })
    expect(preview.counts).toEqual({ exercise: 1, tracking: 1, program: 1, workout: 1, weight: 1, food: 1, favourite: 1, own_food: 2, settings: 1 })
    await next.phone.backup.load(preview)
    await next.phone.start()

    expect(await holds(next)).toEqual(await holds(old))
    expect(kinds(await holds(next))).toEqual(kinds(await holds(old)))
    const [w] = await next.api.workoutAPI.list()
    const [program] = await next.api.programAPI.list()
    expect(w.exercises!.map((e) => e.exercise.name)).toEqual(['Dumbbell Shoulder Press', 'Wall Sit'])
    expect((await next.api.workoutAPI.summaries())[0].program_id).toBe(program.id)
    // The removed exercise can still be brought back.
    const day = program.days![0]
    expect(day.exercises).toHaveLength(2)
    expect(await next.api.userAPI.getSettings()).toMatchObject({ weight_unit: 'kg', display_name: 'Sam', onboarded_at: expect.any(String) })
    // A retry of the deleted workout stays refused, and so does the deleted weigh-in's.
    await expect(next.api.workoutAPI.create({ name: 'Mistake', client_id: '22222222-2222-4222-8222-222222222222', started_at: '2026-03-03T10:00:00Z' } as never))
      .rejects.toMatchObject({ response: { status: 410 } })
    await expect(next.api.weightAPI.log({ weight: 181, client_id: '44444444-4444-4444-8444-444444444444' } as never))
      .rejects.toMatchObject({ response: { status: 410 } })
  })

  it('loading twice adds nothing, and into the phone that wrote it changes nothing', async () => {
    const old = await filled()
    const text = await old.phone.backup.write()
    const before = await holds(old)
    await load(old, text)
    expect(await holds(old)).toEqual(before)

    const next = phoneAt(temp('b.db'))
    await load(next, text)
    await load(next, text)
    expect(await holds(next)).toEqual(before)
  })
})

describe('food written through the app', () => {
  const entry = {
    name: 'Oats', meal: 'breakfast' as const, calories: 300.5, protein: 10, carbs: 50, fat: 5, own: true,
    logged_at: '2026-03-02T23:30:00-08:00', logged_on: '2026-03-02', tz_offset_minutes: -480,
    client_id: '66666666-6666-4666-8666-666666666666',
  }
  const gone = { ...entry, name: 'Toast', own: false, client_id: '77777777-7777-4777-8777-777777777777' }

  async function eaten(): Promise<Phone> {
    const p = await started()
    await p.api.foodAPI.log(entry)
    await p.api.foodAPI.delete((await p.api.foodAPI.log(gone)).id)
    await p.api.savedFoodsAPI.create({ name: 'Oats', calories: 300, serving_quantity: 40, serving_unit: 'g' })
    await p.api.foodAPI.barcode('40000001')
    // Waits for the writes behind the answer.
    await new Promise((r) => setTimeout(r, 20))
    await p.api.userAPI.me()
    return p
  }

  it('comes back from a backup file as it was, the deleted entry staying deleted', async () => {
    const old = await eaten()
    const next = phoneAt(temp('b.db'))
    await load(next, await old.phone.backup.write())
    await next.phone.start()
    expect(await holds(next)).toEqual(await holds(old))
    const strip = (rows: object[]) => rows.map((r) => ({ ...r, id: undefined }))
    expect(strip(await next.api.foodAPI.list('2026-03-02'))).toEqual(strip(await old.api.foodAPI.list('2026-03-02')))
    expect(strip(await next.api.savedFoodsAPI.list())).toEqual(strip(await old.api.savedFoodsAPI.list()))
    expect((await next.api.foodAPI.usual('2026-03-02', 23)).own.map((f) => f.name)).toEqual(['Oats'])
    await next.api.foodAPI.log(entry)
    expect(await next.api.foodAPI.list('2026-03-02')).toHaveLength(1)
    await expect(next.api.foodAPI.log(gone)).rejects.toMatchObject({ response: { status: 410 } })
  })

  it('delete everything leaves no food and no kept product', async () => {
    const p = await eaten()
    const kept = async () => {
      const store = new Store(nodeSource(p.path))
      const found = await store.read((tx) => tx.kept('product:40000001'))
      await store.close()
      return found
    }
    expect(await kept()).not.toBeNull()
    await p.phone.erase()
    expect(existsSync(p.path)).toBe(false)
    await p.phone.start()
    expect(await kept()).toBeNull()
    expect((await holds(p)).filter((d) => ['food', 'own_food', 'favourite'].includes(d.kind))).toEqual([])
    expect(await p.api.foodAPI.history()).toEqual([])
    expect(await p.api.savedFoodsAPI.list()).toEqual([])
  })
})

describe('loading into a phone with data', () => {
  it('adds what is missing and deletes nothing', async () => {
    const old = await filled()
    const other = await started('2026-03-10T00:00:00.000Z')
    await other.api.workoutAPI.create({ name: 'Here already', started_at: '2026-03-09T10:00:00Z' } as never)
    await load(other, await old.phone.backup.write())
    expect((await other.api.workoutAPI.list()).map((w) => w.name)).toEqual(['Here already', 'Monday'])
  })

  it('leaves what was deleted here deleted, unless asked', async () => {
    const p = await filled()
    const text = await p.phone.backup.write()
    const [monday] = await p.api.workoutAPI.list()
    p.clock.at = '2026-03-05T00:00:00.000Z'
    await p.api.workoutAPI.delete(monday.id)
    expect((await p.phone.backup.read(text)).deletedHere).toBe(1)
    await load(p, text)
    expect(await p.api.workoutAPI.list()).toEqual([])
    await load(p, text, { bringBackDeleted: true })
    expect((await p.api.workoutAPI.list()).map((w) => w.name)).toEqual(['Monday'])
  })

  it('takes the later edit of the two, whichever side it is on', async () => {
    const p = await filled()
    const first = await p.phone.backup.write()
    p.clock.at = '2026-03-06T00:00:00.000Z'
    const [monday] = await p.api.workoutAPI.list()
    await p.api.workoutAPI.updateInfo(monday.id, { name: 'Renamed' })
    const second = await p.phone.backup.write()
    await load(p, first)
    expect((await p.api.workoutAPI.list())[0].name).toBe('Renamed')

    const other = phoneAt(temp('b.db'))
    await load(other, first)
    await load(other, second)
    await other.phone.start()
    const list = await other.api.workoutAPI.list()
    expect(list.map((w) => w.name)).toEqual(['Renamed'])
  })

  it('one weigh-in a day and one own exercise a name', async () => {
    const old = await filled()
    const other = await started('2026-03-10T00:00:00.000Z')
    await other.api.weightAPI.log({ weight: 170, logged_at: '2026-03-02T09:00:00Z', logged_on: '2026-03-02' } as never)
    const mine = await other.api.exerciseAPI.create({ name: 'wall sit', muscle_group: 'quadriceps' })
    await load(other, await old.phone.backup.write())
    expect((await other.api.weightAPI.list()).map((w) => w.weight)).toEqual([170])
    expect((await other.api.exerciseAPI.list({ mine: true })).map((e) => e.id)).toEqual([mine.id])
    const [w] = await other.api.workoutAPI.list()
    expect(w.exercises![1].exercise_id).toBe(mine.id)
  })
})

describe('what a load must not do', () => {
  const file = (more: object) => JSON.stringify({ schema_version: 1, units: { weight: 'lb', distance: 'm', duration: 's' }, ...more })
  const weighIn = (p: Phone, weight: number) =>
    p.api.weightAPI.log({ weight, logged_at: '2026-03-02T07:00:00Z', logged_on: '2026-03-02' } as never)

  it('deletes nothing that the file marks as deleted', async () => {
    const p = await filled()
    const before = await holds(p)
    const marks = before.filter((d) => !d.deleted).map((d) => ({ kind: d.kind, uid: d.uid, deleted_at: '2030-01-01T00:00:00Z' }))
    await load(p, file({ deleted: marks }))
    expect(await holds(p)).toEqual(before)
  })

  it('keeps the settings held once something is logged', async () => {
    const p = await started()
    await p.api.userAPI.updateSettings({ weight_unit: 'lbs', display_name: 'Here', onboarding_done: true })
    await weighIn(p, 180)
    await load(p, file({ settings: { weight_unit: 'kg', display_name: 'File', edited_at: '2030-01-01T00:00:00Z' } }))
    expect(await p.api.userAPI.getSettings()).toMatchObject({ weight_unit: 'lbs', display_name: 'Here', onboarded_at: expect.any(String) })
  })

  it('brings no second weigh-in onto a day, and offers none for one only corrected', async () => {
    const p = await started()
    const first = await weighIn(p, 180)
    const text = await p.phone.backup.write()
    await p.api.weightAPI.delete(first.id)
    await weighIn(p, 185)
    expect((await p.phone.backup.read(text)).deletedHere).toBe(0)
    await load(p, text, { bringBackDeleted: true })
    expect((await p.api.weightAPI.list()).map((w) => w.weight)).toEqual([185])

    // The second of a day replaces the first under the same row, whose old id is retired.
    const q = await started()
    for (const [weight, id] of [[180, '6'], [181, '7']] as const) {
      await q.api.weightAPI.log({ weight, logged_on: '2026-03-02', client_id: `${id.repeat(8)}-1111-4111-8111-111111111111` } as never)
    }
    expect((await q.phone.backup.read(await q.phone.backup.write())).deletedHere).toBe(0)
  })

  it('takes no row of a listed kind from other_documents, and the phone still reads', async () => {
    const p = await started()
    const preview = await p.phone.backup.read(file({ other_documents: [{ kind: 'weight', uid: 'junk', body: {} }, { kind: 'workout', uid: 'junk2', body: {} }] }))
    expect(preview).toMatchObject({ leftOut: 2, counts: {} })
    await p.phone.backup.load(preview)
    await expect(p.api.weightAPI.list()).resolves.toEqual([])
    await expect(p.api.workoutAPI.list()).resolves.toEqual([])
  })

  it('keeps when a row was edited, and that an own exercise was archived', async () => {
    const old = await filled()
    const [mine] = await old.api.exerciseAPI.list({ mine: true })
    old.clock.at = '2026-03-05T00:00:00.000Z'
    await old.api.exerciseAPI.archive(mine.id)
    const next = phoneAt(temp('b.db'), '2026-04-01T00:00:00.000Z')
    await load(next, await old.phone.backup.write())
    await next.phone.start()
    const edited = async (p: Phone) => Object.fromEntries((await new Store(nodeSource(p.path)).read((tx) => tx.every()))
      .filter((d) => !d.deleted_at).map((d) => [d.uid, d.edited_at]))
    expect(await edited(next)).toEqual(await edited(old))
    expect(await next.api.exerciseAPI.list({ mine: true })).toEqual([])
  })
})

describe('a database nothing can open', () => {
  it('is put aside, a file takes its place, and delete everything removes both', async () => {
    const old = await filled()
    const text = await old.phone.backup.write()
    const path = temp('broken.db')
    writeFileSync(path, 'not a database at all, but long enough to be read as one'.repeat(20))
    const p = phoneAt(path)
    await expect(p.phone.find()).rejects.toMatchObject({ reason: 'unreadable' })
    const preview = await p.phone.backup.read(text)
    await p.phone.backup.setAside()
    await p.phone.backup.load(preview)
    expect((await p.phone.start()).id).toBe(1)
    expect((await p.api.workoutAPI.list()).map((w) => w.name)).toEqual(['Monday'])
    expect(readFileSync(`${path}.aside/1/db`, 'utf8')).toContain('not a database')
    await p.phone.erase()
    expect(existsSync(`${path}.aside`)).toBe(false)
    expect(await phoneAt(path).phone.find()).toBeNull()
  })

  const NOISE = 'the only copy of a history, and no database any more '.repeat(20)

  it('keeps every file it put aside, and moves no healthy one', async () => {
    const path = temp('broken.db')
    writeFileSync(path, NOISE)
    expect(await phoneAt(path).phone.backup.setAside()).toBe(true)
    writeFileSync(path, `second ${NOISE}`)
    expect(await phoneAt(path).phone.backup.setAside()).toBe(true)
    expect(readFileSync(`${path}.aside/1/db`, 'utf8')).toBe(NOISE)
    expect(readFileSync(`${path}.aside/2/db`, 'utf8')).toBe(`second ${NOISE}`)

    // What a load that failed leaves, or a wait that ran out: a database that opens.
    const p = phoneAt(path)
    await p.phone.start()
    expect(await p.phone.backup.setAside()).toBe(false)
    expect((await p.phone.find())!.inUse).toBe(true)
    expect(existsSync(`${path}.aside/3`)).toBe(false)
  })

  it.each<[string, string, () => Promise<void>]>([
    ['a newer app made it', 'newer', async () => {}],
  ])('one that %s is not moved', async (_what, trouble) => {
    const path = temp('newer.db')
    const inner = nodeSource(path)
    await phoneAt(path).phone.start()
    const phone = createPhone({ source: { ...inner, open: async () => ({ ...(await inner.open()), userVersion: async () => 99 }) }, catalogue: () => catalogue, version: '1' })
    expect(await phone.backup.trouble()).toBe(trouble)
    await expect(phone.backup.setAside()).rejects.toMatchObject({ reason: trouble })
    expect(existsSync(`${path}.aside`)).toBe(false)
  })

  it('a full disk is not a broken database', async () => {
    const path = temp('full.db')
    const inner = nodeSource(path)
    await phoneAt(path).phone.start()
    const phone = createPhone({ source: { ...inner, open: async () => { throw new Error('database or disk is full') } }, catalogue: () => catalogue, version: '1' })
    expect(await phone.backup.trouble()).toBe('full')
    await expect(phone.backup.setAside()).rejects.toThrow()
    expect(existsSync(`${path}.aside`)).toBe(false)
  })

  it('notes when a file was last made', async () => {
    const p = await started()
    expect(await p.phone.backup.lastSaved()).toBeNull()
    await p.phone.backup.markSaved()
    expect(await p.phone.backup.lastSaved()).toBe('2026-03-04T05:06:07.000Z')
  })
})

describe('a file that is not loaded', () => {
  const reason = (text: string): BackupReason | 'loaded' => {
    try {
      fromFile(text, catalogue)
      return 'loaded'
    } catch (err) {
      return (err as BackupFileError).backupReason
    }
  }
  const good = { schema_version: 1, units: { weight: 'lb', distance: 'm', duration: 's' } }

  it.each<[string, string, BackupReason]>([
    ['a picture', '\u0089PNG\r\n', 'foreign'],
    ['a list of numbers', '[1,2]', 'foreign'],
    ['some other JSON', '{"hello":true}', 'foreign'],
    ['other units', JSON.stringify({ ...good, units: { weight: 'kg' } }), 'foreign'],
    ['a newer version', JSON.stringify({ ...good, schema_version: 2 }), 'newer'],
    ['one cut off', '{"schema_version":1,"workouts":[{"na', 'damaged'],
    ['a list that is none', JSON.stringify({ ...good, workouts: 'all of them' }), 'damaged'],
  ])('%s', (_what, text, expected) => {
    expect(reason(text)).toBe(expected)
  })

  it('changes nothing on the phone', async () => {
    const p = await filled()
    const before = await holds(p)
    await expect(p.phone.backup.read('{"schema_version":1,"work')).rejects.toMatchObject({ backupReason: 'damaged' })
    expect(await holds(p)).toEqual(before)
  })

  it('a row the server would refuse is left out and counted, the rest loaded', async () => {
    const workout = { uid: 'w-1', name: 'Good', started_at: '2026-03-01T10:00:00Z', exercises: [] }
    const file = JSON.stringify({
      ...good,
      workouts: [
        workout,
        { ...workout, uid: 'w-2', name: '' },
        { ...workout, uid: 'w-3', started_at: '2026-03-01' },
        { ...workout, uid: 'w-4', exercises: [{ exercise: { oedb_id: catalogue[0].id }, sets: [{ reps: 2.5 }] }] },
      ],
      weight_logs: [{ uid: 'k-1', weight: 9000, logged_at: '2026-03-01T10:00:00Z' }],
      food_logs: [{ uid: 'f-1', name: 'x', meal: 'brunch', logged_at: '2026-03-01T10:00:00Z' }],
    })
    const p = phoneAt(temp('a.db'))
    const preview = await p.phone.backup.read(file)
    expect(preview).toMatchObject({ leftOut: 5, counts: { workout: 1 } })
    await p.phone.backup.load(preview)
    await p.phone.start()
    expect((await p.api.workoutAPI.list()).map((w) => w.name)).toEqual(['Good'])
  })

  it('a load that fails half way leaves nothing behind', async () => {
    const old = await filled()
    const preview = await old.phone.backup.read(await old.phone.backup.write())
    const path = temp('b.db')
    const inner = nodeSource(path)
    let writes = 0
    const phone = createPhone({
      version: '1', catalogue: () => catalogue,
      source: { ...inner, open: async () => {
        const db = await inner.open()
        return { ...db, run: async (sql, params) => { if (sql.includes('INSERT INTO docs') && ++writes === 4) throw new Error('disk is full'); await db.run(sql, params) } }
      } },
    })
    await expect(phone.backup.load(preview)).rejects.toThrow('disk is full')
    expect(await phone.find()).toBeNull()
  })
})

describe('what the preview says and what comes back', () => {
  it('says when everything in the file is already on the phone, and only then', async () => {
    const p = await filled()
    const text = await p.phone.backup.write()
    expect(await p.phone.backup.read(text)).toMatchObject({ allHere: true })
    await p.api.workoutAPI.create({ name: 'Since', started_at: '2026-03-04T10:00:00Z' } as never)
    expect(await p.phone.backup.read(text)).toMatchObject({ allHere: true })
    expect(await p.phone.backup.read(await p.phone.backup.write())).toMatchObject({ allHere: true })
    expect(await phoneAt(temp('b.db')).phone.backup.read(text)).toMatchObject({ allHere: false })
    const other = await started()
    await other.api.workoutAPI.create({ name: 'Other', started_at: '2026-03-04T10:00:00Z' } as never)
    expect(await other.phone.backup.read(text)).toMatchObject({ allHere: false })
  })

  it('notes the file that was loaded as the last one, and where one was written', async () => {
    const old = await filled()
    const text = await old.phone.backup.write()
    const next = phoneAt(temp('b.db'), '2026-04-01T00:00:00.000Z')
    await load(next, text)
    expect(await next.phone.backup.lastSaved()).toBe('2026-03-04T05:06:07.000Z')
    expect(await next.phone.backup.lastSavedHere()).toBe(false)
    await next.phone.backup.markSaved(true)
    expect(await next.phone.backup.lastSavedHere()).toBe(true)
    next.clock.at = '2026-04-02T00:00:00.000Z'
    await next.phone.backup.markSaved()
    expect(await next.phone.backup.lastSavedHere()).toBe(false)
  })

  it('counts a row that is in the file twice once', async () => {
    const workout = { uid: 'w-1', name: 'Twice', started_at: '2026-03-01T10:00:00Z', exercises: [] }
    const file = JSON.stringify({ schema_version: 1, units: { weight: 'lb', distance: 'm', duration: 's' }, workouts: [workout, workout] })
    expect((await phoneAt(temp('a.db')).phone.backup.read(file)).counts).toEqual({ workout: 1 })
  })

  it('keeps an own exercise whose muscle or equipment word is an old one', async () => {
    const file = JSON.stringify({
      schema_version: 1, units: { weight: 'lb', distance: 'm', duration: 's' },
      custom_exercises: [{ uid: 'e-1', name: 'Yoke Walk', muscle_group: 'legs', secondary_muscles: ['core'], equipment: 'yoke', category: 'strongman', tracking_type: 'weight_reps', instructions: ['Walk.'] }],
    })
    const p = phoneAt(temp('a.db'))
    const preview = await p.phone.backup.read(file)
    expect(preview.leftOut).toBe(0)
    await p.phone.backup.load(preview)
    await p.phone.start()
    expect(await p.api.exerciseAPI.list({ mine: true })).toMatchObject([{ name: 'Yoke Walk', muscle_group: 'legs', equipment: 'yoke' }])
  })

  it('refuses secondary muscles that are not text', async () => {
    const file = JSON.stringify({
      schema_version: 1, units: { weight: 'lb', distance: 'm', duration: 's' },
      custom_exercises: [{ uid: 'e-1', name: 'Odd', muscle_group: 'chest', secondary_muscles: [{ a: 1 }, null, 7], equipment: 'other', category: 'strength', tracking_type: 'weight_reps', instructions: [] }],
    })
    expect((await phoneAt(temp('a.db')).phone.backup.read(file)).leftOut).toBe(1)
  })

  it('gives the workouts of a program brought back their day again', async () => {
    const p = await filled()
    const text = await p.phone.backup.write()
    const [before] = await p.api.workoutAPI.summaries()
    const [program] = await p.api.programAPI.list()
    p.clock.at = '2026-03-05T00:00:00.000Z'
    await p.api.programAPI.delete(program.id)
    await load(p, text, { bringBackDeleted: true })
    const [after] = await p.api.workoutAPI.summaries()
    expect(before.program_day_id).toEqual(expect.any(Number))
    // The day has a new number on this phone, as every row of a program brought back.
    const [back] = await p.api.programAPI.list()
    expect(after).toMatchObject({ program_id: back.id, program_day_id: back.days![0].id })
  })
})

describe('the reminder to save a file', () => {
  const train = async (p: Phone, day: number, times = 1) => {
    p.clock.at = `2026-03-${String(day).padStart(2, '0')}T12:00:00.000Z`
    for (let i = 0; i < times; i++) await p.api.workoutAPI.create({ name: 'W', started_at: p.clock.at } as never)
  }

  it('is not silenced by loading a file that lacks this phone\'s own workouts', async () => {
    const other = await filled()
    const text = await other.phone.backup.write()
    const p = await started()
    for (let i = 0; i < 3; i++) await p.api.workoutAPI.create({ name: 'Mine', started_at: '2026-03-01T10:00:00Z' } as never)
    p.clock.at = '2026-03-20T00:00:00.000Z'
    await load(p, text)
    expect(await p.phone.backup.lastSaved()).toBeNull()
    expect(await p.phone.backup.due()).toBe(true)
  })

  it('is not silenced by a file or a "Not now" dated in the future', async () => {
    const other = await filled()
    other.clock.at = '2030-01-01T00:00:00.000Z'
    const text = await other.phone.backup.write()
    const p = phoneAt(temp('b.db'), '2026-03-20T00:00:00.000Z')
    await load(p, text)
    await p.phone.start()
    expect(await p.phone.backup.lastSaved()).toBe('2026-03-20T00:00:00.000Z')
    await train(p, 21, 3)
    p.clock.at = '2030-01-01T00:00:00.000Z'
    await p.phone.backup.later()
    p.clock.at = '2026-05-01T00:00:00.000Z'
    expect(await p.phone.backup.due()).toBe(true)
  })

  it('waits for three workouts no file holds, and a month after a file or "Not now"', async () => {
    const p = await started()
    await train(p, 5, 2)
    expect(await p.phone.backup.due()).toBe(false)
    await train(p, 6)
    expect(await p.phone.backup.due()).toBe(true)
    await p.phone.backup.later()
    expect(await p.phone.backup.due()).toBe(false)
    p.clock.at = '2026-04-06T12:00:00.000Z'
    expect(await p.phone.backup.due()).toBe(true)
    await p.phone.backup.markSaved()
    expect(await p.phone.backup.due()).toBe(false)
    p.clock.at = '2026-05-10T12:00:00.000Z'
    expect(await p.phone.backup.due()).toBe(false)
    for (let i = 0; i < 3; i++) await p.api.workoutAPI.create({ name: 'W', started_at: p.clock.at } as never)
    expect(await p.phone.backup.due()).toBe(true)
  })
})

// An export a server wrote, from before rows had uids, and a row time as its database keeps it.
const serverExport = JSON.stringify({
  schema_version: 1, exported_at: '2026-03-01T00:00:00Z', made_by: 'server', units: { weight: 'lb', distance: 'm', duration: 's' },
  settings: { weight_unit: 'kg', timezone: 'Europe/Berlin', onboarded_at: null, calorie_target: 2000 },
  custom_exercises: [], tracking_overrides: [],
  programs: [{ id: 7, name: 'Old plan', notes: '', created_at: '2026-01-01T00:00:00Z', days: [{ id: 3, order_index: 0, name: 'A', is_rest_day: false, exercises: [] }] }],
  workouts: [{
    id: 9, name: 'Old one', notes: '', duration: 60, started_at: '2026-02-01T10:00:00Z', tz_offset_minutes: null, created_at: '2026-02-01T11:00:00Z',
    program_id: 7, program_day_id: 3,
    exercises: [{ exercise: { id: 44, name: 'Sled Push', oedb_id: '' }, order_index: 0, notes: '', rest_seconds: 0, superset_group: null, sets: [{ set_number: 1, reps: 0, weight: 0, duration: 0, distance: 20, rpe: 0, is_warmup: false }] }],
  }],
  weight_logs: [{ id: 1, weight: 200, notes: '', logged_at: '2026-02-01 07:00:00 +0000 UTC', logged_on: '2026-02-01', created_at: '2026-02-01 07:00:00' }],
})

describe('an older file', () => {
  it('loads, links its workout to its program, and adds nothing the second time', async () => {
    const p = phoneAt(temp('a.db'))
    await load(p, serverExport)
    const first = await holds(p)
    await load(p, serverExport)
    expect(await holds(p)).toEqual(first)
    await p.phone.start()
    const [summary] = await p.api.workoutAPI.summaries()
    const [program] = await p.api.programAPI.list()
    expect(summary).toMatchObject({ name: 'Old one', program_id: program.id, program_day_id: program.days![0].id })
    expect((await p.api.exerciseAPI.list({ mine: true })).map((e) => e.name)).toEqual(['Sled Push'])
    expect((await p.api.weightAPI.list())[0]).toMatchObject({ weight: 200, logged_on: '2026-02-01' })
    expect(await p.api.userAPI.getSettings()).toMatchObject({ weight_unit: 'kg', calorie_target: 2000, onboarded_at: expect.any(String) })
  })
})

// The file the server's restore is tested against (backend/stores/restore_phone_test.go).
describe('the file a server takes', () => {
  it('is the fixture', async () => {
    const p = await filled()
    await addFood(p)
    const stable = (text: string) => {
      const seen = new Map<string, string>()
      // Uids made at random and numbers from the clock are the only things that differ by run.
      return text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}/g, (uid) => {
        if (catalogue.some((e) => e.id === uid)) return uid
        if (!seen.has(uid)) seen.set(uid, `00000000-0000-4000-9000-${String(seen.size + 1).padStart(12, '0')}`)
        return seen.get(uid)!
      })
    }
    const made = stable(await p.phone.backup.write())
    const path = join(__dirname, 'fixtures', 'backup-v1.json')
    if (process.env.WRITE_FIXTURE) writeFileSync(path, `${JSON.stringify(JSON.parse(made), null, 1)}\n`)
    expect(JSON.parse(made)).toEqual(JSON.parse(readFileSync(path, 'utf8')))
  })
})

// A backup from before weight_hidden existed: the field is absent, and weight still shows.
it('a backup without weight_hidden loads, and weight still shows', async () => {
  const file = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'backup-v1.json'), 'utf8'))
  delete file.settings.weight_hidden
  const p = phoneAt(temp('old.db'))
  await load(p, JSON.stringify(file))
  await p.phone.start()
  expect((await p.api.userAPI.getSettings()).weight_hidden).toBe(false)
})

// A backup from before distance_unit: kg still reads as km, as the server's migration does.
it('a backup without distance_unit loads, and kg still reads as km', async () => {
  const file = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'backup-v1.json'), 'utf8'))
  delete file.settings.distance_unit
  const p = phoneAt(temp('nodist.db'))
  await load(p, JSON.stringify(file))
  await p.phone.start()
  expect(await p.api.userAPI.getSettings()).toMatchObject({ weight_unit: 'kg', distance_unit: 'km' })
})

describe('a long history', () => {
  it('writes and loads 5,000 workouts in reasonable time and size', async () => {
    const p = await started()
    await new Store(nodeSource(p.path)).write(async (tx) => {
      for (let i = 0; i < 5000; i++) {
        const at = new Date(Date.UTC(2015, 0, 1) + i * 86_400_000 / 2).toISOString()
        await tx.put({
          kind: 'workout', day: at.slice(0, 10), at,
          body: {
            name: 'W', notes: '', duration: 3600, started_at: at, tz_offset_minutes: 0, created_at: at,
            exercises: [0, 1, 2, 3, 4].map((b) => ({
              id: tx.nextNumber(), uid: `b-${i}-${b}`, exercise: catalogue[b].id, order_index: b, notes: '', rest_seconds: 90, superset_group: null,
              sets: [1, 2, 3, 4].map((n) => ({ id: tx.nextNumber(), uid: `s-${i}-${b}-${n}`, set_number: n, reps: 8, weight: 100, duration: 0, distance: 0, rpe: 0, is_warmup: false })),
            })),
          },
        })
      }
    })
    const from = Date.now()
    const text = await p.phone.backup.write()
    const written = Date.now()
    const next = phoneAt(temp('b.db'))
    const preview = await next.phone.backup.read(text)
    const read = Date.now()
    await next.phone.backup.load(preview)
    const loaded = Date.now()
    process.stdout.write(`5,000 workouts: ${(text.length / 1e6).toFixed(1)} MB, write ${written - from} ms, read ${read - written} ms, load ${loaded - read} ms\n`)
    expect(preview.counts.workout).toBe(5000)
    expect(text.length).toBeLessThan(25e6)
    expect(loaded - from).toBeLessThan(60_000)
  }, 90_000)
})
