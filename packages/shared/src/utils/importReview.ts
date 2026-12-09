import { apiErrorMessage } from '../client'
import { countParams } from './number'
import type {
  ImportMappingChoice,
  ImportMonth,
  ImportNewExercise,
  ImportOptions,
  ImportPreview,
  ImportWarning,
} from '../types'
import type { Translate } from '../i18n'
import { classifyNetworkError } from './networkError'

// What the review screen holds for each exercise name in the file, keyed by `source_name`.
export type RowChoice =
  | { kind: 'match' }
  | { kind: 'existing'; id: number; name: string }
  | ({ kind: 'new' } & ImportNewExercise)
  | { kind: 'unset' }

export type ReviewChoices = Record<string, RowChoice>
export type ImportUnit = 'kg' | 'lb'
export type ImportDateOrder = 'dmy' | 'mdy'
export type ImportBlocker = 'unit' | 'date_order' | 'exercises' | 'nothing_new'

// Matched by the server: keep it. Unmatched with a guess that names a muscle: create it from the
// guess, so the common case needs no tap and the row shows what will be made. Anything else waits
// for the person.
export function initialChoices(preview: ImportPreview): ReviewChoices {
  const out: ReviewChoices = {}
  for (const e of preview.exercises ?? []) {
    if (e.match) out[e.source_name] = { kind: 'match' }
    else if (e.new_guess?.muscle_group) out[e.source_name] = { kind: 'new', ...e.new_guess }
    else out[e.source_name] = { kind: 'unset' }
  }
  return out
}

// A re-run preview (a date order was picked) keeps what the person already chose for every name
// still in the file; names that are new to it start from the server's answer.
export function carryChoices(preview: ImportPreview, previous: ReviewChoices): ReviewChoices {
  const fresh = initialChoices(preview)
  for (const name of Object.keys(fresh)) {
    const kept = previous[name]
    if (!kept) continue
    // A kept match is the server's own word, not the person's, so a fresh answer replaces it. A
    // pick the person made (another exercise, a new one) wins over whatever the server now says.
    if (kept.kind === 'match') continue
    fresh[name] = kept
  }
  return fresh
}

// True when any row differs from what the preview started with: the discard guard's test.
export function choicesChanged(preview: ImportPreview, choices: ReviewChoices): boolean {
  const base = initialChoices(preview)
  const names = new Set([...Object.keys(base), ...Object.keys(choices)])
  for (const name of names) {
    if (JSON.stringify(base[name]) !== JSON.stringify(choices[name])) return true
  }
  return false
}

// How many exercise names are settled by Lyftr's own match, will be created, or wait for the
// person. The summary bar and the grouped list both read this, so they cannot disagree.
export function reviewCounts(choices: ReviewChoices): { matched: number; created: number; needs: number } {
  const out = { matched: 0, created: 0, needs: 0 }
  for (const c of Object.values(choices)) {
    if (c.kind === 'new') out.created++
    else if (c.kind === 'unset') out.needs++
    else out.matched++
  }
  return out
}

// "Use suggestions": every unset row that has a suggestion takes the first one. A row with none is
// left for the person. Rows already settled are never touched.
export function acceptSuggestions(preview: Pick<ImportPreview, 'exercises'>, choices: ReviewChoices): ReviewChoices {
  const out = { ...choices }
  for (const e of preview.exercises ?? []) {
    const top = (e.suggestions ?? [])[0]
    if (top && (out[e.source_name] ?? { kind: 'unset' }).kind === 'unset') {
      out[e.source_name] = { kind: 'existing', id: top.id, name: top.name }
    }
  }
  return out
}

/** How many rows "Use suggestions" would settle. */
export function suggestionCount(preview: Pick<ImportPreview, 'exercises'>, choices: ReviewChoices): number {
  let n = 0
  for (const e of preview.exercises ?? []) {
    if ((e.suggestions ?? []).length > 0 && (choices[e.source_name] ?? { kind: 'unset' }).kind === 'unset') n++
  }
  return n
}

const MATCH_HOW_KEYS = {
  exact: 'settings.data.import.match.exact',
  normalised: 'settings.data.import.match.normalised',
  alias: 'settings.data.import.match.alias',
  custom: 'settings.data.import.match.custom',
} as const

/** Catalog key of the confidence tag for a match; a `how` this client does not know gets none. */
export function matchHowKey(how: string | undefined): (typeof MATCH_HOW_KEYS)[keyof typeof MATCH_HOW_KEYS] | null {
  return how && Object.prototype.hasOwnProperty.call(MATCH_HOW_KEYS, how) ? MATCH_HOW_KEYS[how as keyof typeof MATCH_HOW_KEYS] : null
}

export interface ResultSummary {
  first_date: string
  last_date: string
  months: ImportMonth[]
  /** The file's most-logged exercises by the Lyftr exercise each resolved to; `id` only where one exists. */
  top: { id?: number; name: string; sets: number }[]
}

const TOP_EXERCISES = 5

// What the result page shows of the file, taken before the draft (and its preview) is cleared.
// The counts are the file's, duplicates included, so the page labels them "in this file". An
// exercise created by the import has no id in the result, so it gets no link.
export function resultSummary(preview: ImportPreview, choices: ReviewChoices): ResultSummary {
  const merged = new Map<string, ResultSummary['top'][number]>()
  for (const e of preview.exercises ?? []) {
    const c = choices[e.source_name]
    const hit =
      c?.kind === 'existing' ? { id: c.id, name: c.name }
      : c?.kind === 'match' && e.match ? { id: e.match.id, name: e.match.name }
      : { name: e.source_name }
    // Two file names mapped to one exercise are one row; names with no id stay apart.
    const key = 'id' in hit ? `id:${hit.id}` : `name:${hit.name}`
    const row = merged.get(key)
    if (row) row.sets += e.count
    else merged.set(key, { ...hit, sets: e.count })
  }
  const top = [...merged.values()].sort((a, b) => b.sets - a.sets).slice(0, TOP_EXERCISES)
  return { first_date: preview.first_date, last_date: preview.last_date, months: preview.months ?? [], top }
}

// The request's mapping: matches are left to the server, so an untouched file sends nothing.
export function buildMapping(choices: ReviewChoices): Record<string, ImportMappingChoice> {
  const out: Record<string, ImportMappingChoice> = {}
  for (const [name, c] of Object.entries(choices)) {
    if (c.kind === 'existing') out[name] = c.id
    else if (c.kind === 'new') out[name] = { new: { muscle_group: c.muscle_group, category: c.category, equipment: c.equipment } }
  }
  return out
}

interface ReviewState {
  preview: ImportPreview
  unit: ImportUnit | null
  dateOrder: ImportDateOrder | null
  choices: ReviewChoices
}

/** Workouts the import will write: the file's, less those already held. */
export function importCount(preview: ImportPreview): number {
  return Math.max(0, preview.workouts - preview.already_imported)
}

// Why the primary action is disabled; empty means go.
export function reviewBlockers({ preview, unit, dateOrder, choices }: ReviewState): ImportBlocker[] {
  const out: ImportBlocker[] = []
  if (preview.needs_unit && !unit) out.push('unit')
  if (preview.needs_date_order && !dateOrder) out.push('date_order')
  if (Object.values(choices).some((c) => c.kind === 'unset')) out.push('exercises')
  if (importCount(preview) === 0) out.push('nothing_new')
  return out
}

const BLOCKER_KEYS = {
  unit: 'settings.data.import.blockers.unit',
  date_order: 'settings.data.import.blockers.dateOrder',
  exercises: 'settings.data.import.blockers.exercises',
  nothing_new: 'settings.data.import.blockers.nothingNew',
} as const satisfies Record<ImportBlocker, string>

/** Catalog key of the sentence for a blocker. */
export const blockerKey = (b: ImportBlocker) => BLOCKER_KEYS[b]

// The import request's options. Unit and date order go only when the preview asked, so a file
// that names its own unit is never second-guessed; no timezone, the account's zone applies.
export function buildOptions({ preview, unit, dateOrder, choices }: ReviewState): ImportOptions {
  const out: ImportOptions = {}
  if (preview.needs_unit && unit) out.unit = unit
  if (preview.needs_date_order && dateOrder) out.date_order = dateOrder
  const mapping = buildMapping(choices)
  if (Object.keys(mapping).length > 0) out.mapping = mapping
  return out
}

// The options for re-running the preview after a choice that changes how the file reads.
export function previewOptions(unit: ImportUnit | null, dateOrder: ImportDateOrder | null): ImportOptions {
  const out: ImportOptions = {}
  if (unit) out.unit = unit
  if (dateOrder) out.date_order = dateOrder
  return out
}

const WARNING_KEYS = {
  dropset: 'settings.data.import.warnings.dropset',
  failure: 'settings.data.import.warnings.failure',
  other: 'settings.data.import.warnings.other',
  unreadable_value: 'settings.data.import.warnings.unreadable_value',
  row_skipped: 'settings.data.import.warnings.row_skipped',
  workout_too_large: 'settings.data.import.warnings.workout_too_large',
  workout_unreadable_date: 'settings.data.import.warnings.workout_unreadable_date',
  workout_date_out_of_range: 'settings.data.import.warnings.workout_date_out_of_range',
  unknown: 'settings.data.import.warnings.unknown',
} as const
const PLAIN_CODES = [
  'unreadable_value',
  'row_skipped',
  'workout_too_large',
  'workout_unreadable_date',
  'workout_date_out_of_range',
] as const
const isPlainCode = (c: string): c is (typeof PLAIN_CODES)[number] => (PLAIN_CODES as readonly string[]).includes(c)

// The catalog key for a warning. A code this client does not know gets the generic line.
export function warningKey(w: ImportWarning): (typeof WARNING_KEYS)[keyof typeof WARNING_KEYS] {
  if (w.code === 'set_type_flattened') {
    const d = w.detail ?? ''
    return WARNING_KEYS[d === 'dropset' || d === 'failure' ? d : 'other']
  }
  return WARNING_KEYS[isPlainCode(w.code) ? w.code : 'unknown']
}

// One sentence for a warning, pluralised by its count. The raw code is never shown.
export const warningLine = (w: ImportWarning, t: Translate): string => t(warningKey(w), countParams(w.count))

export type ImportFailureKey = 'settings.data.import.failed' | 'settings.data.import.dateOrder.failed'

// A failed import in words. A timeout may mean it is still finishing on the server, so it says to
// look before running it again.
export function importErrorMessage(err: unknown, t: Translate, fallbackKey: ImportFailureKey): string {
  if (classifyNetworkError(err) === 'timeout') return t('settings.data.import.timeout')
  return apiErrorMessage(err, t(fallbackKey))
}

// A failed preview in words. A preview writes nothing, so a timeout only says to try again.
export function previewErrorMessage(err: unknown, t: Translate, fallbackKey: ImportFailureKey): string {
  if (classifyNetworkError(err) === 'timeout') return t('settings.data.import.previewTimeout')
  return apiErrorMessage(err, t(fallbackKey))
}

// The server's own bound (backend MaxImportBytes). A known size over it is refused before any
// upload, with the same sentence the server's refusal gets.
export const IMPORT_MAX_BYTES = 20 * 1024 * 1024

// Shaped like the server's refusal, so apiErrorMessage words it from errors.api.codes.
export const importFileTooLarge = () =>
  Object.assign(new Error('import file over the size limit'), {
    response: { status: 413, data: { code: 'IMPORT_FILE_TOO_LARGE' } },
  })
