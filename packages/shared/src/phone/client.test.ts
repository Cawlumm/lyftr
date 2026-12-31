import { existsSync } from 'fs'
import { checkedSettings } from './settings'
import { switchBackend, type Backend, type Phone } from '../backend'
import { createClient } from '../client'
import { i18n } from '../i18n'
import type { StorageAdapter } from '../storage'
import type { Exercise } from '../types'
import { bounded, createPhone, NOT_ANSWERED, type PhoneOptions } from './client'
import type { PhoneExercise } from './exercises'
import { Store } from './store'
import { catalogue } from './testing/catalogue'
import { nodeSource } from './testing/nodeDriver'
import { tempDir } from './testing/temp'

const temp = tempDir()
const NOW = '2026-03-04T05:06:07.000Z'
const phoneAt = (path: string, more: Partial<PhoneOptions> = {}) =>
  createPhone({
    source: nodeSource(path), catalogue: () => catalogue, version: '9.9.9', now: () => new Date(NOW),
    // No test here reaches outside.
    fetch: async () => { throw new Error('offline') },
    ...more,
  })
// A new person's numbers begin at the clock.
const FIRST = Date.parse(NOW)
const user = { id: 1, email: '', is_admin: false, created_at: NOW }

const started = async () => {
  const phone = phoneAt(temp('a.db'))
  await phone.start()
  return { phone, api: phone.backend({ onHistoryChanged: () => {} }) }
}
const refused = async (p: Promise<unknown>) => {
  const err = await p.then(() => { throw new Error('answered') }, (e) => e)
  return { status: err.response?.status, code: err.response?.data.code, params: err.response?.data.params }
}
const names = (list: Exercise[]) => list.map((e) => e.name)

describe('the person', () => {
  it('is not there on a new phone, and is after start', async () => {
    const path = temp('a.db')
    const phone = phoneAt(path)
    expect(await phone.find()).toBeNull()
    expect(await phone.start()).toEqual(user)
    expect(await phone.find()).toEqual({ user, inUse: true })
    await phone.rest()
    expect(await phone.find()).toEqual({ user, inUse: false })
    expect(await phone.start()).toEqual(user)
    // The next launch reads it from the database, not from memory.
    expect(await phoneAt(path).find()).toEqual({ user, inUse: true })
  })

  it('rest on a phone with nobody makes nobody', async () => {
    const phone = phoneAt(temp('a.db'))
    await phone.rest()
    expect(await phone.find()).toBeNull()
  })

  it('takes calls in the order asked, however late they land', async () => {
    const phone = phoneAt(temp('a.db'))
    const [a, b] = await Promise.all([phone.start(), phone.start()])
    expect(a).toEqual(b)
    await Promise.all([phone.rest(), phone.start()])
    expect((await phone.find())!.inUse).toBe(true)
    await Promise.all([phone.start(), phone.rest()])
    expect((await phone.find())!.inUse).toBe(false)
  })

  it('erase removes the file, and a late write does not bring one back', async () => {
    const path = temp('a.db')
    const phone = phoneAt(path)
    await phone.start()
    const api = phone.backend({ onHistoryChanged: () => {} })
    await api.userAPI.updateSettings({ display_name: 'Sam' })
    await phone.erase()
    expect(existsSync(path)).toBe(false)
    expect(await refused(api.userAPI.updateSettings({ display_name: 'Sam' }))).toMatchObject({ status: 401, code: 'ACCOUNT_NOT_FOUND' })
    expect(await phone.find()).toBeNull()
    await phone.start()
    expect((await api.userAPI.getSettings()).display_name).toBe('')
  })

  it('does not give the numbers of the person before again', async () => {
    let now = Date.parse(NOW)
    const phone = phoneAt(temp('a.db'), { now: () => new Date(now) })
    const make = async () => {
      await phone.start()
      return (await phone.backend({ onHistoryChanged: () => {} }).exerciseAPI.create({ name: 'Wall Sit', muscle_group: 'quadriceps' })).id
    }
    const before = await make()
    // Starting again the same person keeps counting from where it was.
    now += 60_000
    await phone.start()
    const other = (await phone.backend({ onHistoryChanged: () => {} }).exerciseAPI.create({ name: 'Plank', muscle_group: 'abdominals' })).id
    expect(other).toBe(before + 1)
    await phone.erase()
    expect(await make()).toBeGreaterThan(other)
  })

  it('a call that gets no answer is let go, and the calls after it are answered', async () => {
    const inner = nodeSource(temp('a.db'))
    let hang = false
    const source = {
      ...inner,
      open: async () => {
        const db = await inner.open()
        return { ...db, all: <T>(sql: string, params?: (string | number | null)[]) => (hang ? new Promise<T[]>(() => {}) : db.all<T>(sql, params)) }
      },
    }
    const phone = createPhone({ source, catalogue: () => catalogue, version: '1', waitMs: 50 })
    await phone.start()
    const api = phone.backend({ onHistoryChanged: () => {} })
    hang = true
    expect(await refused(api.userAPI.getSettings())).toMatchObject({ status: 500, code: 'INTERNAL_ERROR' })
  })

  it('a read asked for inside a write is refused in time, and does not stop the calls after it', async () => {
    const phone = phoneAt(temp('a.db'), { waitMs: 50 })
    await phone.start()
    // The bug this guards against: an area's write that asks for a read of its own, which waits for
    // the write to end.
    const api = phone.backend({ onHistoryChanged: () => {} })
    const ctx = bounded(new Store(nodeSource(temp('c.db'))), 50)
    await expect(ctx.write(async () => ctx.read(async () => null))).rejects.toMatchObject({ response: { status: 500 } })
    expect(await ctx.read(async () => 'answered')).toBe('answered')
    expect(await api.userAPI.me()).toMatchObject({ id: 1 })
  })

  it('reads the list only when something asks about an exercise', async () => {
    const load = jest.fn(() => catalogue)
    const phone = phoneAt(temp('a.db'), { catalogue: load })
    await phone.start()
    const api = phone.backend({ onHistoryChanged: () => {} })
    await api.userAPI.getSettings()
    expect(load).not.toHaveBeenCalled()
    await api.exerciseAPI.list()
    await api.exerciseAPI.list()
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('says what it can do', () => {
    const info = phoneAt(temp('a.db')).info
    const off = Object.entries(info).filter(([, v]) => v === false).map(([k]) => k)
    expect(off.sort()).toEqual(['custom_exercise_merge', 'custom_exercise_photos', 'data_import', 'demo_mode', 'invite_required', 'password_reset', 'registration_open', 'year_review'])
    expect(info.version).toBe('9.9.9')
  })
})

describe('every call of the client', () => {
  const answered = [
    'userAPI.me', 'userAPI.getSettings', 'userAPI.updateSettings',
    'exerciseAPI.list', 'exerciseAPI.get', 'exerciseAPI.create', 'exerciseAPI.update', 'exerciseAPI.archive',
    'exerciseAPI.unarchive', 'exerciseAPI.setTrackingType', 'exerciseAPI.clearTrackingType',
    'exerciseAPI.lastSets', 'exerciseAPI.getSummary', 'exerciseAPI.getProgress', 'exerciseAPI.getWorkouts',
    'statsAPI.bests',
    ...['summaries', 'summary', 'list', 'get', 'create', 'update', 'delete', 'updateInfo', 'addSet', 'updateSet', 'removeSet']
      .map((n) => `workoutAPI.${n}`),
    ...['list', 'get', 'create', 'update', 'delete', 'createStarter', 'resolveSuggestions', 'rounds', 'updateInfo', 'orderDays',
      'addDay', 'updateDay', 'removeDay', 'restoreDay', 'addExercises', 'updateExercise', 'removeExercise', 'restoreExercise',
      'orderExercises'].map((n) => `programAPI.${n}`),
    ...['list', 'get', 'log', 'update', 'delete', 'stats'].map((n) => `weightAPI.${n}`),
    ...['list', 'get', 'log', 'update', 'delete', 'stats', 'history', 'usual', 'deleteOwn', 'search', 'barcode']
      .map((n) => `foodAPI.${n}`),
    ...['list', 'create', 'delete'].map((n) => `savedFoodsAPI.${n}`),
    'exportAPI.download',
  ]

  it('has a function, and what none answers yet refuses so that an outbox keeps its entry', async () => {
    const { api } = await started()
    const storage: StorageAdapter = { get: async () => null, set: async () => {}, remove: async () => {} }
    const { api: _a, authAPI: _b, ...server } = createClient(storage)
    for (const [group, methods] of Object.entries(server)) {
      expect(Object.keys((api as never)[group]).sort()).toEqual(Object.keys(methods).sort())
      for (const name of Object.keys(methods)) {
        if (answered.includes(`${group}.${name}`)) continue
        const call = (api as unknown as Record<string, Record<string, () => Promise<unknown>>>)[group][name]
        expect(await refused(call())).toEqual({ status: 501, code: 'INTERNAL_ERROR', params: undefined })
      }
    }
  })

  it('answers every call it says it does, and lists none as both answered and waiting', async () => {
    const { api } = await started()
    for (const path of answered) {
      const [group, name] = path.split('.')
      expect(Object.keys((NOT_ANSWERED as Record<string, object>)[group] ?? {})).not.toContain(name)
      const call = (api as unknown as Record<string, Record<string, () => Promise<unknown>>>)[group][name]
      const status = await call().then(() => 200, (e) => e.response?.status)
      expect([path, status]).not.toEqual([path, 501])
    }
  })

  it('reaches the phone through the switch', async () => {
    const { api } = await started()
    const storage: StorageAdapter = { get: async () => null, set: async () => {}, remove: async () => {} }
    const client = switchBackend(createClient(storage), () => api)
    expect(await client.userAPI.me()).toEqual(user)
  })
})

describe('settings', () => {
  it('a new phone has chosen no targets and has not been onboarded', async () => {
    const { api } = await started()
    expect(await api.userAPI.getSettings()).toMatchObject({
      user_id: 1, weight_unit: 'lbs', calorie_target: 0, protein_target: 0, carb_target: 0, fat_target: 0,
      timezone: 'UTC', display_name: '', onboarded_at: null, equipment: [], plates_kg: { bar: 20 },
    })
  })

  it('changes what is sent and keeps the rest', async () => {
    const { api } = await started()
    await api.userAPI.updateSettings({ weight_unit: 'kg', calorie_target: 2200, display_name: '  Sam  ', equipment: ['barbell'] })
    const after = await api.userAPI.updateSettings({ protein_target: 150, onboarding_done: true, rest_enabled: true })
    expect(after).toMatchObject({ weight_unit: 'kg', calorie_target: 2200, protein_target: 150, display_name: 'Sam', equipment: ['barbell'], onboarded_at: NOW })
    // Kept on the device only, so not by the phone's database either.
    expect(after).not.toHaveProperty('rest_enabled')
    expect(await api.userAPI.getSettings()).toEqual(after)
    expect((await api.userAPI.updateSettings({ onboarding_done: false, display_name: '' }))).toMatchObject({ onboarded_at: NOW, display_name: '' })
  })

  it('marks targets chosen when one is saved, and keeps what a file says', async () => {
    const { api } = await started()
    expect(await api.userAPI.updateSettings({ weight_unit: 'kg' })).not.toHaveProperty('targets_chosen')
    expect(await api.userAPI.updateSettings({ protein_target: 150 })).toMatchObject({ targets_chosen: true })
    expect(checkedSettings({ targets_chosen: false })).toEqual({ targets_chosen: false })
  })

  it('keeps plates as the server does: largest first, each size once', async () => {
    const { api } = await started()
    const after = await api.userAPI.updateSettings({ plates_kg: { bar: 20, sizes: [5, 20, 20, 10] } })
    expect(after.plates_kg).toEqual({ bar: 20, sizes: [20, 10, 5] })
  })

  it('keeps the distance unit apart from the weight unit', async () => {
    const { api } = await started()
    expect(await api.userAPI.getSettings()).toMatchObject({ weight_unit: 'lbs', distance_unit: 'mi' })
    expect(await api.userAPI.updateSettings({ weight_unit: 'kg' })).toMatchObject({ weight_unit: 'kg', distance_unit: 'km' })
    expect(await api.userAPI.updateSettings({ distance_unit: 'mi' })).toMatchObject({ weight_unit: 'kg', distance_unit: 'mi' })
    expect(await api.userAPI.updateSettings({ weight_unit: 'lbs' })).toMatchObject({ weight_unit: 'lbs', distance_unit: 'mi' })
    expect(await refused(api.userAPI.updateSettings({ distance_unit: 'yards' as never }))).toMatchObject({ status: 400, code: 'INVALID_FIELDS' })
  })

  it('keeps weight hidden on the phone, and shows it again when turned back on', async () => {
    const { api } = await started()
    expect(await api.userAPI.getSettings()).toMatchObject({ weight_hidden: false })
    expect(await api.userAPI.updateSettings({ weight_hidden: true })).toMatchObject({ weight_hidden: true })
    expect(await api.userAPI.getSettings()).toMatchObject({ weight_hidden: true })
    expect(await api.userAPI.updateSettings({ weight_hidden: false })).toMatchObject({ weight_hidden: false })
  })

  it('takes whole targets only, and reads no number as nothing sent', async () => {
    const { api } = await started()
    await api.userAPI.updateSettings({ calorie_target: 2000 })
    for (const field of ['calorie_target', 'protein_target', 'carb_target', 'fat_target', 'days_per_week']) {
      expect(await refused(api.userAPI.updateSettings({ [field]: 2.5 }))).toEqual({ status: 400, code: 'NOT_A_NUMBER', params: { field } })
    }
    // Sent to a server, NaN is null on the way: left as it is.
    expect((await api.userAPI.updateSettings({ calorie_target: NaN })).calorie_target).toBe(2000)
    expect(await refused(api.userAPI.updateSettings({ plates_kg: { bar: 20, sizes: [NaN] } }))).toMatchObject({ code: 'INVALID_FIELDS' })
  })

  it('refuses as the server does, and keeps nothing of a refused change', async () => {
    const { api } = await started()
    const update = (data: object) => refused(api.userAPI.updateSettings(data))
    for (const bad of [{ weight_unit: 'stone' }, { calorie_target: -1 }, { days_per_week: 8 }, { display_name: 'x'.repeat(61) }, { goal: 'fly' }, { experience: 'x' }, { plates_kg: { bar: 201, sizes: [] } }]) {
      expect(await update({ protein_target: 100, ...bad })).toMatchObject({ status: 400, code: 'INVALID_FIELDS' })
    }
    expect(await update({ display_name: 'a\nb' })).toMatchObject({ status: 400, code: 'DISPLAY_NAME_CONTROL_CHARS' })
    expect(await update({ equipment: ['barbell', 'barbell'] })).toMatchObject({ status: 422, code: 'INVALID_TAXONOMY', params: { field: 'equipment' } })
    expect(await update({ timezone: '' })).toMatchObject({ status: 400, code: 'TIMEZONE_EMPTY' })
    expect(await update({ timezone: 'Mars/Olympus' })).toMatchObject({ code: 'UNKNOWN_TIMEZONE', params: { timezone: 'Mars/Olympus' } })
    expect((await api.userAPI.getSettings()).protein_target).toBe(0)
  })
})

describe('exercises', () => {
  const lunge = { name: 'Wall Sit', muscle_group: 'quadriceps' }

  it('lists the bundled ones by name, without what is hidden, a page at a time', async () => {
    const { api } = await started()
    const all = await api.exerciseAPI.list()
    expect(names(all)).toEqual(['Barbell Bench Press', 'Barbell Curl', 'Butterfly', 'Dumbbell Shoulder Press', 'Extension', 'Romanian Deadlift', 'Sit-Up'])
    expect(all[0]).toMatchObject({ id: 1, is_custom: false, archived: false, tracking_type: 'weight_reps', instructions: [], description: '' })
    expect(all[0]).not.toHaveProperty('image_url')
    expect((all[0] as PhoneExercise).uid).toBe(catalogue[0].id)
    expect(names(await api.exerciseAPI.list({ limit: 2, page: 2 }))).toEqual(['Butterfly', 'Dumbbell Shoulder Press'])
    // Hidden from the list, still there for the history that names it.
    expect((await api.exerciseAPI.get(8)).name).toBe('Old Lift')
  })

  it('filters by muscle, gear and category', async () => {
    const { api } = await started()
    expect(names(await api.exerciseAPI.list({ muscle_group: 'biceps,triceps' }))).toEqual(['Barbell Curl', 'Extension'])
    expect(names(await api.exerciseAPI.list({ muscle_group: ' Chest ', equipment: 'machine' }))).toEqual(['Butterfly'])
    expect(await api.exerciseAPI.list({ category: 'cardio' })).toEqual([])
  })

  it('searches past accents, hyphens, word order and everyday words, best first', async () => {
    const { api } = await started()
    const find = async (q: string) => names(await api.exerciseAPI.list({ q }))
    expect(await find('situp')).toEqual(['Sit-Up'])
    expect(await find('sit up')).toEqual(['Sit-Up'])
    expect(await find('curl barbell')).toEqual(['Barbell Curl'])
    expect(await find('overhead press')).toEqual(['Dumbbell Shoulder Press'])
    expect(await find('pec deck')).toEqual(['Butterfly'])
    expect(await find('RDL')).toEqual(['Romanian Deadlift'])
    expect(await find('press')).toEqual(['Barbell Bench Press', 'Dumbbell Shoulder Press'])
    expect(await find('barbell')).toEqual(['Barbell Bench Press', 'Barbell Curl'])
    expect(await find('zzz')).toEqual([])
  })

  it('speaks Spanish, and still finds the English name', async () => {
    const { api } = await started()
    await i18n.changeLanguage('es')
    try {
      expect(await api.exerciseAPI.get(7)).toMatchObject({ name: 'Extensión', catalog_name: 'Extension' })
      expect(names(await api.exerciseAPI.list({ q: 'extension' }))).toEqual(['Extensión'])
      expect(names(await api.exerciseAPI.list({ q: 'bench' }))).toEqual(['Press de banca con barra'])
      expect(names(await api.exerciseAPI.list({ q: 'maquina' }))).toEqual(['Aperturas en máquina'])
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it('makes an own exercise, trimmed and defaulted, once for one form', async () => {
    const { api } = await started()
    const input = { name: '  Wall\tSit ', muscle_group: 'Quadriceps', secondary_muscles: ['quadriceps', 'glutes', 'glutes'], description: 'Lean back\n\n Hold ', client_id: '33333333-3333-4333-8333-333333333333' }
    const made = await api.exerciseAPI.create(input)
    expect(made).toMatchObject({
      id: FIRST, name: 'Wall Sit', muscle_group: 'quadriceps', secondary_muscles: ['glutes'], equipment: 'body-only',
      category: 'strength', tracking_type: 'weight_reps', instructions: ['Lean back', 'Hold'], description: 'Lean back\nHold',
      is_custom: true, archived: false,
    })
    expect((made as PhoneExercise).uid).toBe(input.client_id)
    expect(await api.exerciseAPI.create(input)).toEqual(made)
    expect(await api.exerciseAPI.get(made.id)).toEqual(made)
    expect((await api.exerciseAPI.create({ name: 'Run', muscle_group: 'calves', category: 'cardio' })).tracking_type).toBe('distance_time')
    // Own ones are apart from the bundled list.
    expect(names(await api.exerciseAPI.list({ mine: true }))).toEqual(['Run', 'Wall Sit'])
    expect(names(await api.exerciseAPI.list({ q: 'wall' }))).toEqual([])
    expect(names(await api.exerciseAPI.list({ yours: true }))).toEqual(['Run', 'Wall Sit'])
  })

  it('refuses a bad own exercise as the server does', async () => {
    const { api } = await started()
    const make = (data: object) => refused(api.exerciseAPI.create({ ...lunge, ...data }))
    for (const bad of [{ name: ' ', muscle_group: '' }, { name: 'x'.repeat(101) }]) {
      expect(await make(bad)).toMatchObject({ status: 422, code: 'VALIDATION_FAILED' })
    }
    expect(await make({ name: 'a\u0007b' })).toMatchObject({ status: 400, code: 'DISPLAY_NAME_CONTROL_CHARS' })
    expect(await make({ instructions: Array(31).fill('x') })).toMatchObject({ code: 'INSTRUCTIONS_TOO_MANY', params: { max: 30 } })
    expect(await make({ instructions: ['x'.repeat(301)] })).toMatchObject({ code: 'INSTRUCTION_TOO_LONG' })
    expect(await make({ instructions: ['a\u0001'] })).toMatchObject({ code: 'INSTRUCTION_CONTROL_CHARS' })
    expect(await make({ instructions: Array(10).fill('x'.repeat(250)) })).toMatchObject({ code: 'INSTRUCTIONS_TEXT_TOO_LONG', params: { max: 2000 } })
    expect(await make({ client_id: 'not-one' })).toMatchObject({ status: 422, code: 'INVALID_CLIENT_ID' })
    for (const [field, data] of Object.entries({
      muscle_group: { muscle_group: 'wings' }, equipment: { equipment: 'sofa' }, category: { category: 'x' },
      secondary_muscles: { secondary_muscles: ['wings'] }, tracking_type: { tracking_type: 'x' },
    })) {
      expect(await make(data)).toMatchObject({ status: 422, code: 'INVALID_TAXONOMY', params: { field } })
    }
    expect(await api.exerciseAPI.list({ mine: true })).toEqual([])
  })

  it('keeps one active name, whatever its case', async () => {
    const { api } = await started()
    const first = await api.exerciseAPI.create(lunge)
    const taken = { status: 409, code: 'EXERCISE_NAME_TAKEN' }
    expect(await refused(api.exerciseAPI.create({ ...lunge, name: 'WALL sit' }))).toMatchObject(taken)
    const other = await api.exerciseAPI.create({ ...lunge, name: 'Split Squat' })
    expect(await refused(api.exerciseAPI.update(other.id, lunge))).toMatchObject(taken)
    expect(await api.exerciseAPI.update(first.id, { ...lunge, name: 'WALL SIT' })).toMatchObject({ name: 'WALL SIT' })

    expect((await api.exerciseAPI.archive(first.id)).archived).toBe(true)
    expect((await api.exerciseAPI.archive(first.id)).archived).toBe(true)
    expect(names(await api.exerciseAPI.list({ mine: true }))).toEqual(['Split Squat'])
    expect((await api.exerciseAPI.get(first.id)).archived).toBe(true)
    await api.exerciseAPI.create(lunge)
    expect(await refused(api.exerciseAPI.unarchive(first.id))).toEqual({ ...taken, params: { name: 'WALL SIT' } })
  })

  it('an edit that names no tracking type keeps the one stored', async () => {
    const { api } = await started()
    const made = await api.exerciseAPI.create({ ...lunge, tracking_type: 'time' })
    expect((await api.exerciseAPI.update(made.id, { ...lunge, category: 'cardio' })).tracking_type).toBe('time')
    expect((await api.exerciseAPI.update(made.id, { ...lunge, tracking_type: 'reps' })).tracking_type).toBe('reps')
  })

  it('will not bring back a 501st', async () => {
    const { api } = await started()
    const first = await api.exerciseAPI.create(lunge)
    await api.exerciseAPI.archive(first.id)
    for (let i = 0; i < 500; i++) await api.exerciseAPI.create({ ...lunge, name: `Lift ${i}` })
    expect(await refused(api.exerciseAPI.unarchive(first.id))).toEqual({ status: 409, code: 'CUSTOM_EXERCISE_LIMIT', params: { limit: 500 } })
  }, 60_000)

  it('stops at 500 active own exercises', async () => {
    const { api } = await started()
    for (let i = 0; i < 500; i++) await api.exerciseAPI.create({ ...lunge, name: `Lift ${i}` })
    expect(await refused(api.exerciseAPI.create(lunge))).toEqual({ status: 409, code: 'CUSTOM_EXERCISE_LIMIT', params: { limit: 500 } })
  }, 60_000)

  it('changes only own exercises', async () => {
    const { api } = await started()
    const calls: ((id: number) => Promise<unknown>)[] = [
      (id) => api.exerciseAPI.update(id, lunge), (id) => api.exerciseAPI.archive(id), (id) => api.exerciseAPI.unarchive(id),
    ]
    for (const call of calls) {
      expect(await refused(call(1))).toMatchObject({ status: 403, code: 'EXERCISE_NOT_CUSTOM' })
      expect(await refused(call(123456))).toMatchObject({ status: 404, code: 'EXERCISE_NOT_FOUND' })
    }
    expect(await refused(api.exerciseAPI.get(123456))).toMatchObject({ code: 'EXERCISE_NOT_FOUND' })
  })

  it('keeps a choice of how a bundled exercise is tracked, and drops it again', async () => {
    const { api } = await started()
    expect(await api.exerciseAPI.setTrackingType(1, 'Time')).toMatchObject({ tracking_type: 'time', tracking_type_overridden: true })
    expect((await api.exerciseAPI.setTrackingType(1, 'reps')).tracking_type).toBe('reps')
    expect((await api.exerciseAPI.list({ q: 'bench' }))[0]).toMatchObject({ tracking_type: 'reps', tracking_type_overridden: true })
    // Choosing the exercise's own type is no choice.
    expect(await api.exerciseAPI.setTrackingType(1, 'weight_reps')).not.toHaveProperty('tracking_type_overridden')
    await api.exerciseAPI.setTrackingType(1, 'time')
    expect((await api.exerciseAPI.clearTrackingType(1)).tracking_type).toBe('weight_reps')
    expect((await api.exerciseAPI.clearTrackingType(1)).tracking_type).toBe('weight_reps')

    expect(await refused(api.exerciseAPI.setTrackingType(1, 'x'))).toMatchObject({ code: 'INVALID_TAXONOMY', params: { field: 'tracking_type' } })
    expect(await refused(api.exerciseAPI.setTrackingType(123456, 'time'))).toMatchObject({ code: 'EXERCISE_NOT_FOUND' })
    const own = await api.exerciseAPI.create(lunge)
    expect(await refused(api.exerciseAPI.setTrackingType(own.id, 'time'))).toMatchObject({ status: 400, code: 'INVALID_EXERCISE_ID' })
  })
})
