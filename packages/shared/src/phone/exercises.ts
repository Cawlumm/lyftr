import './marker'
import type { Backend } from '../backend'
import type { CustomExerciseInput, Exercise } from '../types'
import taxonomy from '../utils/customExerciseTaxonomy.json'
import { exercisePage } from '../utils/stamp'
import { TRACKING_TYPES, type TrackingType } from '../utils/trackingType'
import { uuidV4 } from '../utils/uuid'
import type { CatalogExercise, PhoneContext } from './context'
import { checkFields, hasControl, length, refusal, type Violation } from './errors'
import type { Doc, Reader, Writer } from './store'

// Exercises on the phone: the bundled list, the person's own (kind 'exercise', uid = their lasting
// id) and their choice of how a bundled one is tracked (kind 'tracking'). The rules for own ones are
// the server's (controllers/exercises.go, stores/exercise_custom.go). The search is wider than the
// server's: accents, word order and everyday words.

/** The server's answer and the lasting id, which the client's type does not name yet. */
export type PhoneExercise = Exercise & { uid: string }

export interface OwnExercise {
  name: string
  muscle_group: string
  secondary_muscles: string[]
  equipment: string
  category: string
  tracking_type: string
  instructions: string[]
  archived: boolean
}

interface Tracking {
  exercise: string
  tracking_type: string
}

const MAX_OWN = 500
const MAX_NAME = 100
const MAX_SECONDARY = 10
const MAX_DESCRIPTION = 2000
const MAX_STEPS = 30
const MAX_STEP_CHARS = 300
const MAX_STEPS_TEXT = 2000
const CLIENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// Words people use for a lift that the catalogue calls something else.
const EVERYDAY: Record<string, string[]> = {
  'overhead press': ['shoulder press', 'military press'],
  ohp: ['shoulder press', 'military press'],
  'pec deck': ['butterfly'],
  'pec fly': ['butterfly'],
  rdl: ['romanian deadlift'],
  'chin up': ['chin'],
  'abs crunch': ['crunch'],
}

const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9Ͱ-￿]+/g, ' ').trim()

/** How well a name answers a search, smallest first as the server ranks them; null when it does not.
 *  "situp" finds "Sit-Up", "curl barbell" finds "Barbell Curl". */
function rank(name: string, query: string): number | null {
  const n = plain(name)
  if (n === query) return 0
  if (n.startsWith(query)) return 1
  if (` ${n}`.includes(` ${query}`)) return 2
  const words = n.split(' ')
  if (n.replace(/ /g, '').includes(query.replace(/ /g, ''))) return 3
  return query.split(' ').every((q) => words.some((w) => w.startsWith(q))) ? 3 : null
}

/** An exercise with what a search reads. */
interface Found {
  exercise: PhoneExercise
  names: string[]
}

const spanish = (ctx: PhoneContext) => ctx.locale().toLowerCase().split('-')[0] === 'es'

function fromCatalogue(ctx: PhoneContext, e: CatalogExercise, override?: string): Found {
  const name = spanish(ctx) ? e.name_es : e.name
  return {
    names: name === e.name ? [name] : [name, e.name],
    exercise: {
      id: e.n,
      uid: e.id,
      name,
      ...(name !== e.name ? { catalog_name: e.name } : {}),
      muscle_group: e.muscle_group,
      secondary_muscles: e.secondary_muscles,
      category: e.category,
      equipment: e.equipment,
      description: '',
      instructions: [],
      is_custom: false,
      archived: false,
      tracking_type: override ?? e.tracking_type,
      ...(override ? { tracking_type_overridden: true } : {}),
    },
  }
}

export const fromOwn = (doc: Doc<OwnExercise>): PhoneExercise => ({
  id: doc.n,
  uid: doc.uid,
  name: doc.body.name,
  muscle_group: doc.body.muscle_group,
  secondary_muscles: doc.body.secondary_muscles,
  category: doc.body.category,
  equipment: doc.body.equipment,
  description: doc.body.instructions.join('\n'),
  instructions: doc.body.instructions,
  is_custom: true,
  archived: doc.body.archived,
  tracking_type: doc.body.tracking_type,
})

const overrides = async (tx: Reader) => new Map((await tx.list<Tracking>('tracking')).map((d) => [d.body.exercise, d]))

const notFound = () => refusal('EXERCISE_NOT_FOUND')

/** The exercise a number names, as the reader sees it, or null. For every area that shows one. */
export async function exerciseByNumber(ctx: PhoneContext, tx: Reader, n: number): Promise<PhoneExercise | null> {
  const listed = ctx.catalogue.find((e) => e.n === n)
  if (listed) return fromCatalogue(ctx, listed, (await overrides(tx)).get(listed.id)?.body.tracking_type).exercise
  const own = await tx.byNumber<OwnExercise>('exercise', n)
  return own ? fromOwn(own) : null
}

async function ownDoc(ctx: PhoneContext, tx: Reader, id: number): Promise<Doc<OwnExercise>> {
  if (ctx.catalogue.some((e) => e.n === id)) throw refusal('EXERCISE_NOT_CUSTOM')
  const doc = await tx.byNumber<OwnExercise>('exercise', id)
  if (!doc) throw notFound()
  return doc
}

// Room for one more active own exercise.
const room = async (tx: Reader) => {
  const active = (await tx.list<OwnExercise>('exercise')).filter((d) => !d.body.archived)
  if (active.length >= MAX_OWN) throw refusal('CUSTOM_EXERCISE_LIMIT', { limit: MAX_OWN })
}

const nameTaken = async (tx: Reader, name: string, except?: string) => {
  const own = await tx.list<OwnExercise>('exercise')
  return own.some((d) => d.uid !== except && !d.body.archived && d.body.name.toLowerCase() === name.toLowerCase())
}

const lines = (list: string[]) => list.map((s) => s.replace(/\t/g, ' ').trim()).filter(Boolean)
const slug = (s: string | undefined) => (s ?? '').trim().toLowerCase()

// What a person typed, as the server takes it: trimmed, defaulted, then checked in its order.
function checked(input: CustomExerciseInput): Omit<OwnExercise, 'archived'> {
  const name = (input.name ?? '').replace(/[​‌‍⁠﻿]/g, '').replace(/\t/g, ' ').trim()
  const muscle = slug(input.muscle_group)
  const instructions = input.instructions != null ? lines(input.instructions) : lines((input.description ?? '').replace(/\r/g, '\n').split('\n'))
  const secondary = [...new Set((input.secondary_muscles ?? []).map(slug))].filter((m) => m && m !== muscle)
  if (instructions.length > MAX_STEPS) throw refusal('INSTRUCTIONS_TOO_MANY', { max: MAX_STEPS })
  if (instructions.some(hasControl)) throw refusal('INSTRUCTION_CONTROL_CHARS')
  if (instructions.some((s) => length(s) > MAX_STEP_CHARS)) throw refusal('INSTRUCTION_TOO_LONG', { max: MAX_STEP_CHARS })
  if (length(instructions.join('\n')) > MAX_STEPS_TEXT) throw refusal('INSTRUCTIONS_TEXT_TOO_LONG', { max: MAX_STEPS_TEXT })
  const broken: Violation[] = []
  if (!name) broken.push({ code: 'REQUIRED', params: { field: 'name' } })
  if (length(name) > MAX_NAME) broken.push({ code: 'TOO_LONG', params: { field: 'name', max: MAX_NAME } })
  if (!muscle) broken.push({ code: 'REQUIRED', params: { field: 'muscle_group' } })
  if (secondary.length > MAX_SECONDARY) broken.push({ code: 'TOO_MANY_ITEMS', params: { field: 'secondary_muscles', max: MAX_SECONDARY } })
  if (length(instructions.join('\n')) > MAX_DESCRIPTION) broken.push({ code: 'TOO_LONG', params: { field: 'description', max: MAX_DESCRIPTION } })
  checkFields(broken)
  if (hasControl(name)) throw refusal('DISPLAY_NAME_CONTROL_CHARS')
  return {
    name,
    muscle_group: muscle,
    secondary_muscles: secondary,
    equipment: slug(input.equipment) || 'body-only',
    category: slug(input.category) || 'strength',
    tracking_type: slug(input.tracking_type),
    instructions,
  }
}

function checkTaxonomy(e: Omit<OwnExercise, 'archived'>) {
  const bad = (field: string) => refusal('INVALID_TAXONOMY', { field })
  if (!taxonomy.muscles.includes(e.muscle_group)) throw bad('muscle_group')
  if (!taxonomy.equipment.includes(e.equipment)) throw bad('equipment')
  if (!taxonomy.categories.includes(e.category)) throw bad('category')
  if (e.secondary_muscles.some((m) => !taxonomy.muscles.includes(m))) throw bad('secondary_muscles')
  if (e.tracking_type && !TRACKING_TYPES.includes(e.tracking_type as TrackingType)) throw bad('tracking_type')
}

// The server's default for a new exercise that names none (stores.DefaultTrackingType).
const defaultTracking = (category: string) => (category === 'cardio' ? 'distance_time' : category === 'stretching' ? 'time' : 'weight_reps')

const save = async (tx: Writer, uid: string, body: OwnExercise) => fromOwn(await tx.put({ kind: 'exercise', uid, body }))

export type ExerciseAnswers = Pick<Backend['exerciseAPI'],
  'list' | 'get' | 'create' | 'update' | 'archive' | 'unarchive' | 'setTrackingType' | 'clearTrackingType'>

export function exerciseApi(ctx: PhoneContext): ExerciseAnswers {
  const get = async (tx: Reader, id: number) => {
    const found = await exerciseByNumber(ctx, tx, id)
    if (!found) throw notFound()
    return found
  }

  // A choice of how a bundled exercise is tracked; the list's own type is no choice.
  const track = async (id: number, type: string | null) => ctx.write(async (tx) => {
    const listed = ctx.catalogue.find((e) => e.n === id)
    if (!listed) throw (await tx.byNumber('exercise', id)) ? refusal('INVALID_EXERCISE_ID') : notFound()
    const held = (await overrides(tx)).get(listed.id)
    if (type === null || type === listed.tracking_type) {
      if (held) await tx.delete(held.uid)
    } else {
      await tx.put<Tracking>({ kind: 'tracking', uid: held?.uid, body: { exercise: listed.id, tracking_type: type } })
    }
    return get(tx, id)
  })

  const setArchived = (id: number, archived: boolean) => ctx.write(async (tx) => {
    const doc = await ownDoc(ctx, tx, id)
    if (doc.body.archived === archived) return fromOwn(doc)
    if (!archived) {
      await room(tx)
      if (await nameTaken(tx, doc.body.name, doc.uid)) throw refusal('EXERCISE_NAME_TAKEN', { name: doc.body.name })
    }
    return save(tx, doc.uid, { ...doc.body, archived })
  })

  return {
    list: (params) => {
      const p: NonNullable<typeof params> = exercisePage(params)
      return ctx.read(async (tx) => {
        const muscles = slug(p.muscle_group).split(',').map((m) => m.trim()).filter(Boolean)
        const category = slug(p.category)
        const equipment = slug(p.equipment)
        const q = plain(p.q ?? '')
        const searches = q ? [q, ...(EVERYDAY[q] ?? [])] : []
        const chosen = await overrides(tx)
        const listed = () => ctx.catalogue.map((e) => fromCatalogue(ctx, e, chosen.get(e.id)?.body.tracking_type))
        const own = async () => (await tx.list<OwnExercise>('exercise'))
          .filter((d) => !d.body.archived)
          .map((d): Found => ({ exercise: fromOwn(d), names: [d.body.name] }))

        let pool: Found[]
        let last = new Map<string, string>()
        if (p.mine) {
          pool = await own()
        } else if (p.yours) {
          last = await ctx.logged(tx)
          // A logged exercise the catalogue no longer lists stays; an archived own one does not.
          pool = [...listed().filter((f) => last.has(f.exercise.uid)), ...(await own())]
        } else {
          const gone = new Set(ctx.catalogue.filter((e) => e.hidden).map((e) => e.n))
          pool = listed().filter((f) => !gone.has(f.exercise.id))
        }

        const hits = pool.flatMap(({ exercise, names }) => {
          if (muscles.length && !muscles.includes(exercise.muscle_group)) return []
          if (category && exercise.category !== category) return []
          if (equipment && exercise.equipment !== equipment) return []
          const ranks = searches.flatMap((s) => names.map((n) => rank(n, s))).filter((r): r is number => r !== null)
          if (searches.length && !ranks.length) return []
          return [{ exercise, rank: ranks.length ? Math.min(...ranks) : 0 }]
        })
        const logged = (e: PhoneExercise) => (!q && p.yours && !p.mine ? last.get(e.uid) ?? '' : '')
        hits.sort((a, b) =>
          a.rank - b.rank ||
          logged(b.exercise).localeCompare(logged(a.exercise)) ||
          a.exercise.name.localeCompare(b.exercise.name) ||
          a.exercise.id - b.exercise.id)

        const limit = p.limit && p.limit > 0 && p.limit <= 2000 ? p.limit : 100
        const from = p.page && p.page > 1 ? (p.page - 1) * limit : 0
        return hits.slice(from, from + limit).map((h) => h.exercise)
      })
    },
    get: (id) => ctx.read((tx) => get(tx, id)),
    create: async (input) => {
      const made = checked(input)
      const clientId = input.client_id ?? ''
      if (clientId && !CLIENT_ID.test(clientId)) throw refusal('INVALID_CLIENT_ID')
      checkTaxonomy(made)
      return ctx.write(async (tx) => {
        let uid = clientId
        if (uid) {
          // A retry finds the row it already made, deleted or not; an id used for something else
          // gets a new one.
          const held = await tx.get<OwnExercise>(uid, { deleted: true })
          if (held?.kind === 'exercise' && !held.deleted_at) return fromOwn(held)
          if (held) uid = ''
        }
        await room(tx)
        if (await nameTaken(tx, made.name)) throw refusal('EXERCISE_NAME_TAKEN', { name: made.name })
        return save(tx, uid || uuidV4(), { ...made, tracking_type: made.tracking_type || defaultTracking(made.category), archived: false })
      })
    },
    update: async (id, input) => {
      const made = checked(input)
      checkTaxonomy(made)
      return ctx.write(async (tx) => {
        const doc = await ownDoc(ctx, tx, id)
        if (await nameTaken(tx, made.name, doc.uid)) throw refusal('EXERCISE_NAME_TAKEN', { name: made.name })
        // An update that names no type keeps the one stored.
        return save(tx, doc.uid, { ...made, tracking_type: made.tracking_type || doc.body.tracking_type, archived: doc.body.archived })
      })
    },
    archive: (id) => setArchived(id, true),
    unarchive: (id) => setArchived(id, false),
    setTrackingType: async (id, type) => {
      const chosen = slug(type)
      if (!TRACKING_TYPES.includes(chosen as TrackingType)) throw refusal('INVALID_TAXONOMY', { field: 'tracking_type' })
      return track(id, chosen)
    },
    clearTrackingType: (id) => track(id, null),
  }
}
