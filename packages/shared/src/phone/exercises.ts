import './marker'
import { phoneError, type Backend } from '../backend'
import type { CustomExerciseInput, Exercise } from '../types'
import { exercisePage } from '../utils/stamp'
import { TRACKING_TYPES, type TrackingType } from '../utils/trackingType'
import { uuidV4 } from '../utils/uuid'
import type { CatalogExercise, PhoneContext } from './context'
import { refusal, refuseAs } from './errors'
import { customExerciseRefusal, normaliseCustomExercise } from './limits'
import { attach, photosOf, photoUid, type PhotoBox } from './photos'
import type { Doc, Reader, Writer } from './store'
import { defaultTrackingType } from './trackingDefault'

// Exercises on the phone: the bundled list, the person's own (kind 'exercise', uid = their lasting
// id) and their choice of how a bundled one is tracked (kind 'tracking'). The rules for own ones are
// the server's (controllers/exercises.go, stores/exercise_custom.go). The search matches the
// server's (stores/exercise_search.go): accents, word order and everyday words.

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

// Words people use for a lift that the catalogue calls something else.
const EVERYDAY: Record<string, string[]> = {
  'overhead press': ['shoulder press', 'military press'],
  ohp: ['shoulder press', 'military press'],
  'pec deck': ['butterfly'],
  'pec fly': ['butterfly'],
  'seated row': ['seated cable rows'],
  'chest fly': ['dumbbell flyes', 'butterfly'],
  rdl: ['romanian deadlift'],
  'chin up': ['chin'],
  'abs crunch': ['crunch'],
  squat: ['barbell squat'],
  deadlift: ['barbell deadlift'],
  sentadilla: ['sentadilla con barra'],
  'peso muerto': ['peso muerto con barra'],
}

const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9Ͱ-￿]+/g, ' ').trim()

/** Without its spaces and a plural s: "push up" is "Pushups". */
const bare = (s: string) => s.replace(/ /g, '').replace(/s$/, '')

/** How well a name answers a search, smallest first as the server ranks them; null when it does not.
 *  "situp" finds "Sit-Up", "curl barbell" finds "Barbell Curl". */
function rank(name: string, query: string): number | null {
  const n = plain(name)
  if (bare(n) === bare(query)) return 0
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
      secondary_muscles: [...e.secondary_muscles],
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

/** `photos`: photosOf. */
export const fromOwn = (doc: Doc<OwnExercise>, photos: ReadonlyMap<string, string>): PhoneExercise => ({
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
  ...(photos.has(doc.uid) && { photo_id: photos.get(doc.uid) }),
})

const overrides = async (tx: Reader) => new Map((await tx.list<Tracking>('tracking')).map((d) => [d.body.exercise, d]))

const notFound = () => refusal('EXERCISE_NOT_FOUND')

/** Every exercise as the reader sees it now, for the documents that name them by lasting id: a
 *  renamed or archived one reads anew everywhere, and no document is written for it. */
export interface ExerciseBook {
  byNumber(n: number): PhoneExercise
  byId(uid: string): PhoneExercise
  /** The numbers a write may name. */
  known: ReadonlySet<number>
}

interface Listed {
  byNumber: Map<number, CatalogExercise>
  byId: Map<string, CatalogExercise>
}

const lists = new WeakMap<readonly CatalogExercise[], Listed>()

const listed = (list: readonly CatalogExercise[]): Listed => {
  let held = lists.get(list)
  if (!held) lists.set(list, (held = { byNumber: new Map(list.map((e) => [e.n, e])), byId: new Map(list.map((e) => [e.id, e])) }))
  return held
}

// An exercise another phone knows and this one does not: a newer app's longer list, or one still to
// come. It has a number made from its uid, so that a program or workout edited here goes on naming it.
// The numbers lie above every other (a row's is counted from the clock).
const strangers = new Map<number, string>()
const strangerNumber = (uid: string): number => {
  let a = 0x811c9dc5
  let b = 5381
  for (let i = 0; i < uid.length; i++) {
    a = Math.imul(a ^ uid.charCodeAt(i), 16777619)
    b = (Math.imul(b, 33) ^ uid.charCodeAt(i)) | 0
  }
  const n = 2 ** 52 + ((b >>> 0) % 2 ** 19) * 2 ** 32 + (a >>> 0)
  strangers.set(n, uid)
  return n
}
const scanned = new WeakSet<PhoneContext>()

// A document can name an exercise that is not here only if it came from somewhere else.
const unknown = (n: number, uid: string): PhoneExercise => ({
  id: n, uid, name: '', muscle_group: '', secondary_muscles: [], category: '', equipment: '', description: '',
  instructions: [], tracking_type: 'weight_reps',
})

export async function exerciseBook(ctx: PhoneContext, tx: Reader): Promise<ExerciseBook> {
  const list = listed(ctx.catalogue)
  const chosen = await overrides(tx)
  const photos = await photosOf(tx)
  const own = (await tx.list<OwnExercise>('exercise')).map((d) => fromOwn(d, photos))
  const ownByNumber = new Map(own.map((e) => [e.id, e]))
  const ownById = new Map(own.map((e) => [e.uid, e]))
  const views = new Map<number, PhoneExercise>()
  const view = (e: CatalogExercise) => {
    let held = views.get(e.n)
    if (!held) views.set(e.n, (held = fromCatalogue(ctx, e, chosen.get(e.id)?.body.tracking_type).exercise))
    return held
  }
  // A workout in progress may hold such a number from before the app was last closed.
  if (!scanned.has(ctx)) {
    const here = (uid: string) => list.byId.has(uid) || ownById.has(uid)
    const rows = (body: any) => [...body.days, ...body.removed_days].flatMap((d) => [...d.exercises, ...d.removed])
    const named = [
      ...(await tx.list<any>('program')).flatMap((d) => rows(d.body)), ...(await ctx.workouts(tx)).flatMap((d) => d.body.exercises),
    ].map((row) => row.exercise as string)
    for (const uid of new Set(named)) if (uid && !here(uid)) strangerNumber(uid)
    scanned.add(ctx)
  }
  const known = new Set([...list.byNumber.keys(), ...ownByNumber.keys(), ...strangers.keys()])
  const byId = (uid: string): PhoneExercise => {
    const e = list.byId.get(uid)
    if (e) return view(e)
    const mine = ownById.get(uid)
    if (mine || !uid) return mine ?? unknown(0, '')
    const n = strangerNumber(uid)
    known.add(n)
    return unknown(n, uid)
  }
  return {
    byNumber: (n) => {
      const e = list.byNumber.get(n)
      const stranger = strangers.get(n)
      return e ? view(e) : ownByNumber.get(n) ?? (stranger ? byId(stranger) : unknown(n, ''))
    },
    byId,
    known,
  }
}

/** The exercise a number names, as the reader sees it, or null. For every area that shows one. */
export async function exerciseByNumber(ctx: PhoneContext, tx: Reader, n: number): Promise<PhoneExercise | null> {
  const listed = ctx.catalogue.find((e) => e.n === n)
  if (listed) return fromCatalogue(ctx, listed, (await overrides(tx)).get(listed.id)?.body.tracking_type).exercise
  const own = await tx.byNumber<OwnExercise>('exercise', n)
  return own ? fromOwn(own, await photosOf(tx)) : null
}

async function ownDoc(ctx: PhoneContext, tx: Reader, id: number): Promise<Doc<OwnExercise>> {
  if (ctx.catalogue.some((e) => e.n === id)) throw refusal('EXERCISE_NOT_CUSTOM')
  const doc = await tx.byNumber<OwnExercise>('exercise', id)
  if (!doc) throw notFound()
  return doc
}

/** The person's other own exercises that are not archived, by name: what a new or returning name is
 *  held against. */
const otherNames = async (tx: Reader, except?: string) =>
  (await tx.list<OwnExercise>('exercise')).filter((d) => d.uid !== except && !d.body.archived).map((d) => d.body.name)

const slug = (s: string | undefined) => (s ?? '').trim().toLowerCase()

// What a person typed, as the server stores it.
function normalised(input: CustomExerciseInput): Omit<OwnExercise, 'archived'> {
  const e = normaliseCustomExercise(input)
  return {
    name: e.name,
    muscle_group: e.muscle_group,
    secondary_muscles: e.secondary_muscles,
    equipment: e.equipment,
    category: e.category,
    tracking_type: e.tracking_type,
    instructions: e.instructions,
  }
}

const save = async (tx: Writer, uid: string, body: OwnExercise) =>
  fromOwn(await tx.put({ kind: 'exercise', uid, body }), await photosOf(tx))

export type ExerciseAnswers = Pick<Backend['exerciseAPI'],
  'list' | 'get' | 'create' | 'update' | 'archive' | 'unarchive' | 'setTrackingType' | 'clearTrackingType' | 'uploadPhoto' | 'deletePhoto' | 'photo'>

export function exerciseApi(ctx: PhoneContext, photos: PhotoBox): ExerciseAnswers {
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
    if (doc.body.archived === archived) return fromOwn(doc, await photosOf(tx))
    // Coming back, it has to fit the cap and the names as a new one does.
    if (!archived) refuseAs(customExerciseRefusal(doc.body, { others: await otherNames(tx, doc.uid) }))
    return save(tx, doc.uid, { ...doc.body, archived })
  })

  return {
    list: (params) => {
      const p: NonNullable<typeof params> = exercisePage(params)
      return ctx.read(async (tx) => {
        const muscles = slug(p.muscle_group).split(',').map((m) => m.trim()).filter(Boolean)
        const category = slug(p.category)
        const equipment = slug(p.equipment)
        const typed = (p.q ?? '').trim().toLowerCase()
        const q = plain(p.q ?? '')
        const searches = q ? [q, ...(EVERYDAY[q] ?? [])] : []
        const chosen = await overrides(tx)
        const listed = () => ctx.catalogue.map((e) => fromCatalogue(ctx, e, chosen.get(e.id)?.body.tracking_type))
        const own = async () => {
          const photos = await photosOf(tx)
          return (await tx.list<OwnExercise>('exercise'))
            .filter((d) => !d.body.archived)
            .map((d): Found => ({ exercise: fromOwn(d, photos), names: [d.body.name] }))
        }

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
          const exact = typed !== '' && names.some((n) => n.toLowerCase().includes(typed))
          if (!searches.length) return typed === '' || exact ? [{ exercise, exact, rank: 0, word: 0, sort: typed && plain(exercise.name) }] : []
          let bestRank: number | null = null
          let bestWord = 0
          for (const [word, s] of searches.entries()) {
            const ranks = names.map((n) => rank(n, s)).filter((r): r is number => r !== null)
            if (!ranks.length) continue
            const found = Math.min(...ranks)
            if (bestRank === null || found < bestRank || (found === bestRank && word < bestWord)) {
              bestRank = found
              bestWord = word
            }
          }
          if (bestRank === null) return []
          return [{ exercise, exact, rank: bestRank, word: bestWord, sort: plain(exercise.name) }]
        })
        const logged = (e: PhoneExercise) => (!q && p.yours && !p.mine ? last.get(e.uid) ?? '' : '')
        hits.sort((a, b) =>
          a.rank - b.rank ||
          Number(b.exact) - Number(a.exact) ||
          a.word - b.word ||
          logged(b.exercise).localeCompare(logged(a.exercise)) ||
          // The folded name in a search, as the server has it: no language's own order.
          (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0) ||
          a.exercise.name.localeCompare(b.exercise.name) ||
          a.exercise.id - b.exercise.id)

        const limit = p.limit && p.limit > 0 && p.limit <= 2000 ? p.limit : 100
        const from = p.page && p.page > 1 ? (p.page - 1) * limit : 0
        return hits.slice(from, from + limit).map((h) => h.exercise)
      })
    },
    get: (id) => ctx.read((tx) => get(tx, id)),
    create: async (input) => {
      // The fields first, as the server: a bad one is told even on a retry.
      refuseAs(customExerciseRefusal(input))
      const made = normalised(input)
      return ctx.write(async (tx) => {
        let uid = input.client_id ?? ''
        if (uid) {
          // A retry finds the row it already made, whatever the cap and the names say now; an id used
          // for something else gets a new one.
          const held = await tx.get<OwnExercise>(uid, { deleted: true })
          if (held?.kind === 'exercise' && !held.deleted_at) return fromOwn(held, await photosOf(tx))
          if (held) uid = ''
        }
        refuseAs(customExerciseRefusal(input, { others: await otherNames(tx) }))
        return save(tx, uid || uuidV4(), { ...made, tracking_type: made.tracking_type || defaultTrackingType(made.category), archived: false })
      })
    },
    update: async (id, input) => {
      refuseAs(customExerciseRefusal(input, { update: true }))
      const made = normalised(input)
      return ctx.write(async (tx) => {
        const doc = await ownDoc(ctx, tx, id)
        refuseAs(customExerciseRefusal(input, { update: true, others: await otherNames(tx, doc.uid) }))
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
    uploadPhoto: async (id, file) => {
      // The option is not shown then; the photo would stay on this phone alone.
      if (!photos.allowed()) throw phoneError(501, 'INTERNAL_ERROR')
      await ctx.read((tx) => ownDoc(ctx, tx, id))
      const photoId = photos.newId()
      return photos.adding(photoId, file, () => ctx.write(async (tx) => {
        const doc = await ownDoc(ctx, tx, id)
        await attach(tx, doc.uid, photoId)
        return fromOwn(doc, await photosOf(tx))
      }))
    },
    deletePhoto: (id) => ctx.write(async (tx) => {
      const doc = await ownDoc(ctx, tx, id)
      await tx.delete(photoUid(doc.uid))
      return fromOwn(doc, await photosOf(tx))
    }),
    photo: (_id, size, photoId) => photos.show(photoId, size),
  }
}
