// The backup file: the server's account export (backend/stores/export.go, schema version 1) with
// what the phone also holds as extra fields, which a server passes over. So one file is what a
// person saves, what the phone loads again and what POST /restore takes. Pure: backupLoad.ts writes
// it into the store.
//
// A row is its document as it lies here, its exercise written out as the export writes it, plus
// uid, id and edited_at. Kinds the export has no list for go to other_documents as they are.
import './marker'
import type { Offer } from './offers'
import { addDays } from '../utils/dateUtils'
import taxonomy from '../utils/customExerciseTaxonomy.json'
import { TRACKING_TYPES } from '../utils/trackingType'
import type { CatalogExercise } from './context'
import {
  customExerciseRefusal, foodRefusal, isDay, programRefusal, savedFoodRefusal, weightRefusal, workoutRefusal,
} from './limits'
import { checkedSettings, PHONE_USER_ID } from './settings'
import type { Doc, Kind } from './store'
import { unsound } from './weeks'
import { ownDay, utcInstant } from './workoutDocs'

export const BACKUP_VERSION = 1
const UNITS = { weight: 'lb', distance: 'm', duration: 's' }

/** The lists of the export that hold one flat row a document. */
const FLAT = { weight: 'weight_logs', food: 'food_logs', favourite: 'saved_foods', own_food: 'own_foods', week_number: 'week_numbers', pause: 'pauses' } as const
const LISTS = ['custom_exercises', 'tracking_overrides', 'programs', 'workouts', ...Object.values(FLAT), 'deleted', 'other_documents'] as const

type Body = Record<string, any>

/** Why a file is not loaded at all. Nothing has been changed. */
export type BackupReason = 'foreign' | 'newer' | 'damaged'

export class BackupFileError extends Error {
  constructor(readonly backupReason: BackupReason) {
    super(`the backup file is ${backupReason}`)
    this.name = 'BackupFileError'
  }
}

export interface FileDoc {
  kind: Kind
  uid: string
  day: string | null
  at: string | null
  /** Null in a file that does not say (a server's export): it never beats what is held. */
  edited_at: string | null
  made: string | null
  /** The document's body, exercises named by lasting id. */
  body: Body
}

export interface BackupContents {
  exportedAt: string | null
  docs: FileDoc[]
  deleted: { kind: Kind; uid: string; deleted_at: string }[]
  goneLogs: string[]
  goneProgramRows: string[]
  /** Rows that break a limit and are not loaded. */
  leftOut: number
}

/** The same uuid from the same words, for rows of a file from before uids. */
export function derivedUid(...parts: (string | number)[]): string {
  const text = parts.join('\u0000')
  const hex = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b].map((seed) => {
    let h = seed >>> 0
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0
    // Spread the last characters over the whole word.
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0
    return (h ^ (h >>> 13) >>> 0).toString(16).padStart(8, '0').slice(-8)
  }).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`
}

/** The kinds with a list of their own, whose rows are checked there. */
const LISTED = new Set<string>(['workout', 'program', 'exercise', 'tracking', 'settings', ...Object.keys(FLAT)])

/** The index columns a row gives by itself. Only a diary entry has a day and a moment. */
const indexOf = (kind: string, body: Body): { day: string | null; at: string | null } =>
  (kind === 'weight' || kind === 'food' ? { day: body.logged_on ?? null, at: body.logged_at ?? null } : { day: null, at: null })

// ---- writing

export interface FileMeta {
  exportedAt: string
  appVersion: string
  goneLogs: string[]
  goneProgramRows: string[]
}

export function toFile(docs: readonly Doc<any>[], meta: FileMeta, catalogue: readonly CatalogExercise[]): string {
  const listed = new Map(catalogue.map((e) => [e.id, e]))
  const live = docs.filter((d) => !d.deleted_at)
  const of = (kind: Kind) => live.filter((d) => d.kind === kind)
  const own = new Map(of('exercise').map((d) => [d.uid, d]))
  const ref = (uid: string) => {
    const e = listed.get(uid)
    if (e) return { id: e.n, oedb_id: e.id, slug: e.slug, name: e.name }
    const mine = own.get(uid)
    return mine ? { id: mine.n, custom_uuid: uid, name: mine.body.name } : { id: 0, oedb_id: uid, name: '' }
  }
  const named = (row: Body) => ({ ...row, exercise: ref(row.exercise) })
  const ids = (d: Doc<unknown>) => ({ id: d.n, uid: d.uid, edited_at: d.edited_at })
  const day = (d: Body) => ({
    ...d,
    exercises: d.exercises.map((r: Body, i: number) => ({ ...named(r), order_index: i })),
    removed: d.removed.map(named),
  })

  const flat = Object.fromEntries(Object.entries(FLAT).map(([kind, list]) => [list, of(kind as Kind).map((d) => {
    const row: Body = { ...d.body, ...ids(d) }
    // The index columns, only where the row does not give them itself.
    const index = indexOf(kind, d.body)
    if (d.day !== index.day) row.phone_day = d.day
    if (d.at !== index.at) row.phone_at = d.at
    return row
  })]))
  const [settings] = of('settings')

  return JSON.stringify({
    schema_version: BACKUP_VERSION,
    exported_at: meta.exportedAt,
    app_version: meta.appVersion,
    made_by: 'phone',
    units: UNITS,
    ...(settings && { settings: { ...settings.body, user_id: undefined, uid: settings.uid, edited_at: settings.edited_at } }),
    custom_exercises: of('exercise').map((d) => {
      const { archived, ...body } = d.body
      return { ...body, ...ids(d), custom_uuid: d.uid, description: body.instructions.join('\n'), archived_at: archived ? d.edited_at : null }
    }),
    tracking_overrides: of('tracking').map((d) => ({ ...d.body, ...ids(d), exercise: ref(d.body.exercise) })),
    workouts: of('workout').map((d) => ({ ...d.body, ...ids(d), exercises: d.body.exercises.map(named) })),
    programs: of('program').map((d) => ({
      ...d.body, ...ids(d),
      days: d.body.days.map((x: Body, i: number) => ({ ...day(x), order_index: i })),
      removed_days: d.body.removed_days.map(day),
    })),
    ...flat,
    other_documents: live.filter((d) => !LISTED.has(d.kind))
      .map((d) => ({ kind: d.kind, uid: d.uid, day: d.day, at: d.at, edited_at: d.edited_at, body: d.body })),
    deleted: docs.filter((d) => d.deleted_at).map((d) => ({ kind: d.kind, uid: d.uid, deleted_at: d.deleted_at })),
    gone_client_ids: meta.goneLogs,
    gone_program_rows: meta.goneProgramRows,
  })
}

// ---- reading

const isRow = (v: unknown): v is Body => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const rowsOf = (v: unknown): Body[] => {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v) || !v.every(isRow)) throw new Error('not a list of rows')
  return v
}
const uidOf = (v: unknown): string => (typeof v === 'string' && /^[-_0-9a-zA-Z]{1,64}$/.test(v) ? v : '')

// The database's way of writing a moment, as some rows of a server's export have it.
const instant = (v: unknown): any => (typeof v === 'string'
  ? v.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}(\.\d+)?)( \+0000 UTC)?$/, '$1T$2Z') : v)
const moment = (v: unknown): string | null => {
  const at = str(instant(v))
  return at && !at.startsWith('0001-') && !Number.isNaN(Date.parse(at)) ? at : null
}
const dayOf = (v: unknown): string => str(v).slice(0, 10)

/** Null, or a number. */
const optional = (v: unknown) => v === undefined || v === null || (typeof v === 'number' && Number.isFinite(v))

/** What a workout suggests for its program; the workout stands without it. */
const offersIn = (v: unknown): Offer[] | undefined => {
  const number = (n: unknown) => typeof n === 'number' && Number.isFinite(n)
  const sound = (Array.isArray(v) ? v : []).filter((o) => isRow(o) && uidOf(o.set) && moment(o.at) && number(o.weight) && number(o.reps)
    && isRow(o.beat) && Object.values(o.beat).every(number)) as Offer[]
  return sound.length > 0 ? sound : undefined
}

/** Reads a file. Throws BackupFileError; rows that break a limit are counted and left out. */
export function fromFile(text: string, catalogue: readonly CatalogExercise[]): BackupContents {
  let file: any
  try {
    file = JSON.parse(text)
  } catch {
    // What begins as ours was cut off or changed; anything else was never ours.
    throw new BackupFileError(/^\s*\{\s*"schema_version"/.test(text) ? 'damaged' : 'foreign')
  }
  if (!isRow(file) || !Number.isInteger(file.schema_version) || file.schema_version < 1) throw new BackupFileError('foreign')
  if (file.schema_version > BACKUP_VERSION) throw new BackupFileError('newer')
  if (!isRow(file.units) || Object.entries(UNITS).some(([k, v]) => file.units[k] !== v)) throw new BackupFileError('foreign')
  try {
    return contents(file, catalogue)
  } catch {
    throw new BackupFileError('damaged')
  }
}

function contents(file: Body, catalogue: readonly CatalogExercise[]): BackupContents {
  const list = Object.fromEntries(LISTS.map((name) => [name, rowsOf(file[name])])) as Record<(typeof LISTS)[number], Body[]>
  const docs: FileDoc[] = []
  let leftOut = 0

  // One row. A row whose shape breaks the reading of it is left out as a refused one is.
  const each = (rows: Body[], read: (row: Body, i: number) => FileDoc | null) => {
    rows.forEach((row, i) => {
      let doc: FileDoc | null = null
      try {
        doc = read(row, i)
      } catch {
        // Counted below.
      }
      if (doc) docs.push(doc)
      else leftOut++
    })
  }
  const doc = (kind: Kind, row: Body, body: Body, more: Partial<FileDoc> = {}): FileDoc => {
    const made = moment(row.created_at)
    return {
      kind,
      uid: uidOf(row.uid) || derivedUid(kind, Number(row.id) || 0, made ?? '', str(row.name), str(row.brand)),
      day: null,
      at: null,
      edited_at: moment(row.edited_at),
      made,
      body,
      ...more,
    }
  }

  // Exercises: the catalogue's, the file's own, or one made for a name nothing here has.
  const byId = new Map(catalogue.map((e) => [e.id, e]))
  const bySlug = new Map(catalogue.map((e) => [e.slug, e]))
  const byName = new Map(catalogue.flatMap((e) => [[e.name_es.toLowerCase(), e], [e.name.toLowerCase(), e]]))
  const ownIds = new Set<string>()
  const ownByName = new Map<string, string>()

  each(list.custom_exercises, (row) => {
    const uid = uidOf(row.custom_uuid) || uidOf(row.uid) || derivedUid('exercise', Number(row.id) || 0, str(row.name))
    const archived = !!row.archived_at
    const input = {
      name: str(row.name), muscle_group: str(row.muscle_group), secondary_muscles: row.secondary_muscles ?? [],
      equipment: str(row.equipment), category: str(row.category), tracking_type: str(row.tracking_type),
      instructions: row.instructions ?? [],
    }
    // One made for an unknown name has no muscle, as the server's. An old word, which a server
    // keeps, is kept too: the rest of the row is still checked.
    const known = (words: readonly string[], v: string, other: string) => (words.includes(v) ? v : other)
    const checked = {
      ...input,
      muscle_group: known(taxonomy.muscles, input.muscle_group, 'chest'),
      equipment: known(taxonomy.equipment, input.equipment, 'other'),
      category: known(taxonomy.categories, input.category, 'strength'),
      secondary_muscles: Array.isArray(input.secondary_muscles) ? input.secondary_muscles.filter((m) => typeof m !== 'string' || taxonomy.muscles.includes(m)) : input.secondary_muscles,
    }
    if (!input.name || customExerciseRefusal(checked, { update: true })) return null
    ownIds.add(uid)
    if (!archived) ownByName.set(input.name.toLowerCase(), uid)
    return doc('exercise', row, { ...input, archived }, { uid })
  })

  const made = new Set<string>()
  const exerciseUid = (ref: unknown, sets: Body[]): string => {
    if (!isRow(ref)) throw new Error('no exercise')
    const custom = uidOf(ref.custom_uuid)
    if (custom && ownIds.has(custom)) return custom
    const oedb = uidOf(ref.oedb_id)
    const name = str(ref.name)
    const found = byId.get(oedb) ?? bySlug.get(str(ref.slug)) ?? (oedb || ref.slug || custom ? undefined : byName.get(name.toLowerCase()))
    if (found) return found.id
    const held = custom ? undefined : ownByName.get(name.toLowerCase())
    if (held) return held
    const uid = custom || oedb || derivedUid('unknown exercise', str(ref.slug), name.toLowerCase())
    if (name && !made.has(uid)) {
      made.add(uid)
      const distance = sets.some((s) => s.distance > 0 || s.target_distance > 0)
      const time = sets.some((s) => (s.duration > 0 || s.target_duration > 0) && !s.reps && !s.target_reps)
      docs.push(doc('exercise', {}, {
        name, muscle_group: '', secondary_muscles: [], equipment: 'other',
        category: distance ? 'cardio' : 'strength',
        tracking_type: distance ? 'distance_time' : time ? 'time' : 'weight_reps',
        instructions: [], archived: false,
      }, { uid }))
    }
    return uid
  }

  each(list.tracking_overrides, (row) => {
    if (!(TRACKING_TYPES as string[]).includes(row.tracking_type)) return null
    const exercise = exerciseUid(row.exercise, [])
    return doc('tracking', row, { exercise, tracking_type: row.tracking_type }, { uid: uidOf(row.uid) || derivedUid('tracking', exercise) })
  })

  if (isRow(file.settings)) {
    const { uid, edited_at, user_id: _, onboarded_at, ...sent } = file.settings
    // Each setting on its own, as a server's restore takes them.
    const body: Body = { user_id: PHONE_USER_ID }
    for (const [key, value] of Object.entries(sent)) {
      try {
        Object.assign(body, checkedSettings({ [key]: value }))
      } catch {
        // Left as it was.
      }
    }
    if (moment(onboarded_at)) body.onboarded_at = onboarded_at
    docs.push(doc('settings', { uid, edited_at }, body, { uid: uidOf(uid) || derivedUid('settings') }))
  }

  // Programs before the workouts, which name their days.
  const programs = new Map<number, string>()
  const days = new Map<number, string>()
  each(list.programs, (row) => {
    const uid = uidOf(row.uid) || derivedUid('program', Number(row.id) || 0, str(row.created_at))
    const set = (s: Body, of: string, i: number) => {
      if (!optional(s.suggested_weight) || !optional(s.suggested_reps)) throw new Error('not a number')
      return { ...s, id: s.id ?? i + 1, uid: uidOf(s.uid) || derivedUid(of, 'set', i) }
    }
    const exercise = (r: Body, of: string, i: number) => {
      const { order_index: _, exercise: ref, ...rest } = r
      const own = uidOf(r.uid) || derivedUid(of, 'row', i)
      return {
        ...rest, id: r.id ?? i + 1, uid: own, exercise: exerciseUid(ref, rowsOf(r.sets)),
        notes: str(r.notes), rest_seconds: r.rest_seconds ?? 0, superset_group: r.superset_group ?? null,
        sets: rowsOf(r.sets).map((s, j) => set(s, own, j)),
      }
    }
    const day = (d: Body, i: number) => {
      const { order_index: _, ...rest } = d
      const own = uidOf(d.uid) || derivedUid(uid, 'day', i)
      if (d.id) days.set(d.id, own)
      return {
        ...rest, id: d.id ?? i + 1, uid: own, name: str(d.name), is_rest_day: !!d.is_rest_day,
        exercises: rowsOf(d.exercises).map((r, j) => exercise(r, own, j)),
        removed: rowsOf(d.removed).map((r, j) => exercise(r, `${own} removed`, j)),
      }
    }
    const { id, uid: _, edited_at: __, exercises: _dayless, ...rest } = row
    const created = moment(row.created_at)
    if (typeof row.name !== 'string' || !created) return null
    const body = {
      ...rest,
      name: row.name,
      notes: str(row.notes),
      created_at: created,
      days: rowsOf(row.days).map(day),
      removed_days: rowsOf(row.removed_days).map(day),
      gone_client_ids: Array.isArray(row.gone_client_ids) ? row.gone_client_ids.filter((x: unknown) => typeof x === 'string') : [],
    }
    const request = {
      name: body.name,
      days: body.days.map((d) => ({ ...d, exercises: d.exercises.map((x) => ({ ...x, exercise_id: 1 })) })),
    }
    if (programRefusal(request)) return null
    if (id) programs.set(id, uid)
    return doc('program', row, body, { uid, at: created })
  })

  each(list.workouts, (row) => {
    const uid = uidOf(row.uid) || derivedUid('workout', Number(row.id) || 0, str(row.created_at))
    const blocks = rowsOf(row.exercises).map((b, i) => {
      const own = uidOf(b.uid) || derivedUid(uid, 'exercise', i)
      const sets = rowsOf(b.sets)
      return {
        ...b, id: b.id ?? i + 1, uid: own, exercise: exerciseUid(b.exercise, sets),
        order_index: b.order_index ?? i, notes: str(b.notes), rest_seconds: b.rest_seconds ?? 0,
        superset_group: b.superset_group ?? null,
        sets: sets.map((s, j) => ({
          ...s, id: s.id ?? j + 1, uid: uidOf(s.uid) || derivedUid(own, 'set', j), set_number: s.set_number ?? j + 1,
          reps: s.reps ?? 0, weight: s.weight ?? 0, duration: s.duration ?? 0, distance: s.distance ?? 0,
          rpe: s.rpe ?? 0, is_warmup: !!s.is_warmup,
        })),
      }
    })
    const { id: _, uid: __, edited_at: ___, ...rest } = row
    const startedAt = str(instant(row.started_at))
    if (typeof row.name !== 'string' || !startedAt) return null
    const request = {
      name: row.name, duration: row.duration ?? 0, started_at: startedAt, tz_offset_minutes: row.tz_offset_minutes ?? 0,
      exercises: blocks.map((b) => ({ ...b, exercise_id: 1 })),
    }
    if (workoutRefusal(request, { update: true })) return null
    const body: Body = {
      ...rest,
      name: row.name,
      notes: str(row.notes),
      duration: request.duration,
      started_at: utcInstant(startedAt),
      tz_offset_minutes: request.tz_offset_minutes,
      created_at: moment(row.created_at) ?? utcInstant(startedAt),
      program_uid: uidOf(row.program_uid) || programs.get(row.program_id),
      program_day_uid: uidOf(row.program_day_uid) || days.get(row.program_day_id),
      offers: offersIn(row.offers),
      exercises: blocks,
    }
    delete body.program_id
    delete body.program_day_id
    return doc('workout', row, body, { uid, day: ownDay(body as any), at: body.started_at })
  })

  const flat = (kind: keyof typeof FLAT, refused: (body: Body, day: string | null) => unknown) => each(list[FLAT[kind]], (row) => {
    const { id: _, uid: __, edited_at: ___, phone_day, phone_at, user_id: ____, ...body } = row
    for (const key of ['logged_at', 'created_at', 'used_at']) if (body[key] !== undefined) body[key] = instant(body[key])
    if (kind === 'weight' || kind === 'food') {
      body.logged_on = dayOf(body.logged_on) || dayOf(body.logged_at)
      if (!body.logged_at || !isDay(body.logged_on) || addDays(body.logged_on, 0) !== body.logged_on) return null
    }
    const index = indexOf(kind, body)
    const day = phone_day !== undefined ? phone_day : index.day
    if (refused(body, day)) return null
    return doc(kind, row, body, {
      day,
      at: phone_at !== undefined ? phone_at : index.at,
    })
  })
  flat('weight', (b) => weightRefusal(b, true))
  flat('food', (b) => foodRefusal(b, true))
  flat('favourite', savedFoodRefusal)
  flat('own_food', savedFoodRefusal)
  flat('week_number', (b, day) => unsound('week_number', day, b))
  flat('pause', (b, day) => unsound('pause', day, b))

  // What this version has no list for, as it was.
  // A kind with a list comes in by its list only, where it is checked.
  each(list.other_documents, (row) => (typeof row.kind === 'string' && !LISTED.has(row.kind) && uidOf(row.uid) && isRow(row.body)
    ? doc(row.kind as Kind, row, row.body, { day: row.day ?? null, at: row.at ?? null })
    : null))

  const texts = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  return {
    exportedAt: moment(file.exported_at),
    docs,
    deleted: list.deleted.flatMap((d) => (uidOf(d.uid) && typeof d.kind === 'string' && moment(d.deleted_at)
      ? [{ kind: d.kind as Kind, uid: d.uid, deleted_at: d.deleted_at }] : [])),
    goneLogs: texts(file.gone_client_ids),
    goneProgramRows: texts(file.gone_program_rows),
    leftOut,
  }
}
