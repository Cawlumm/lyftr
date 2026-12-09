import {
  buildMapping, buildOptions, carryChoices, choicesChanged, importCount, initialChoices, previewOptions,
  reviewBlockers, warningLine, importErrorMessage, previewErrorMessage, blockerKey,
} from './importReview'
import type { Translate } from '../i18n'
import type { ImportPreview, ImportPreviewExercise } from '../types'

const ex = (over: Partial<ImportPreviewExercise>): ImportPreviewExercise => ({
  source_name: 'X', count: 3, workouts: 1, match: null, suggestions: [], new_guess: null, ...over,
})
const preview = (over: Partial<ImportPreview> = {}): ImportPreview => ({
  format: 'set_rows', unit: 'kg', needs_unit: false, needs_date_order: false, workouts: 4, sets: 20,
  first_date: '2026-01-01', last_date: '2026-02-01', already_imported: 0, exercises: [], warnings: [], ...over,
})
const guess = { muscle_group: 'chest', category: 'strength', equipment: 'barbell' }
const t = ((key: string, o?: Record<string, unknown>) => `${key}|${o?.count}`) as unknown as Translate

describe('initialChoices', () => {
  it('matched, guess with a muscle, guess without a muscle', () => {
    const p = preview({
      exercises: [
        ex({ source_name: 'Bench', match: { id: 1, name: 'Bench Press', how: 'exact' } }),
        ex({ source_name: 'Fly', new_guess: guess }),
        ex({ source_name: 'Odd', new_guess: { ...guess, muscle_group: '' } }),
        ex({ source_name: 'None' }),
      ],
    })
    expect(initialChoices(p)).toEqual({
      Bench: { kind: 'match' },
      Fly: { kind: 'new', ...guess },
      Odd: { kind: 'unset' },
      None: { kind: 'unset' },
    })
  })
})

describe('carryChoices and choicesChanged', () => {
  const p = preview({ exercises: [ex({ source_name: 'Odd' }), ex({ source_name: 'Fly', new_guess: guess })] })
  it('keeps earlier choices by source name and starts new names from the server', () => {
    const prev = { Odd: { kind: 'existing' as const, id: 9, name: 'Row' }, Gone: { kind: 'unset' as const } }
    const next = carryChoices(p, prev)
    expect(next.Odd).toEqual(prev.Odd)
    expect(next.Fly).toEqual({ kind: 'new', ...guess })
    expect(next.Gone).toBeUndefined()
  })
  it('keeps a pick the person made over a fresh server match; only a kept match yields', () => {
    const matched = preview({ exercises: [ex({ source_name: 'Odd', match: { id: 1, name: 'Bench Press', how: 'exact' } })] })
    const picked = { Odd: { kind: 'existing' as const, id: 9, name: 'Row' } }
    expect(carryChoices(matched, picked).Odd).toEqual(picked.Odd)
    const created = { Odd: { kind: 'new' as const, ...guess } }
    expect(carryChoices(matched, created).Odd).toEqual(created.Odd)
    expect(carryChoices(matched, { Odd: { kind: 'match' as const } }).Odd).toEqual({ kind: 'match' })
  })
  it('reports a change only when a row differs from the start', () => {
    expect(choicesChanged(p, initialChoices(p))).toBe(false)
    expect(choicesChanged(p, { ...initialChoices(p), Odd: { kind: 'existing', id: 1, name: 'A' } })).toBe(true)
  })
})

describe('buildMapping', () => {
  it('omits untouched matches and encodes existing and new', () => {
    expect(buildMapping({
      A: { kind: 'match' },
      B: { kind: 'existing', id: 7, name: 'Row' },
      C: { kind: 'new', ...guess },
      D: { kind: 'unset' },
    })).toEqual({ B: 7, C: { new: guess } })
  })
})

describe('reviewBlockers', () => {
  const base = { unit: null, dateOrder: null, choices: {} }
  it('unit, date order, unset exercise, nothing new', () => {
    expect(reviewBlockers({ ...base, preview: preview() })).toEqual([])
    expect(reviewBlockers({ ...base, preview: preview({ needs_unit: true, unit: '' }) })).toEqual(['unit'])
    expect(reviewBlockers({ ...base, unit: 'lb', preview: preview({ needs_unit: true, unit: '' }) })).toEqual([])
    expect(reviewBlockers({ ...base, preview: preview({ needs_date_order: true }) })).toEqual(['date_order'])
    expect(reviewBlockers({ ...base, dateOrder: 'mdy', preview: preview({ needs_date_order: true }) })).toEqual([])
    expect(reviewBlockers({ ...base, preview: preview(), choices: { A: { kind: 'unset' } } })).toEqual(['exercises'])
    expect(reviewBlockers({ ...base, preview: preview({ workouts: 2, already_imported: 2 }) })).toEqual(['nothing_new'])
  })
  it('counts what will be imported', () => {
    expect(importCount(preview({ workouts: 5, already_imported: 2 }))).toBe(3)
  })
  it('names a catalog key per blocker', () => {
    expect(blockerKey('date_order')).toBe('settings.data.import.blockers.dateOrder')
    expect(blockerKey('nothing_new')).toBe('settings.data.import.blockers.nothingNew')
    expect(blockerKey('unit')).toBe('settings.data.import.blockers.unit')
  })
})

describe('buildOptions', () => {
  it('sends unit and date_order only when the preview asked', () => {
    const choices = { B: { kind: 'existing' as const, id: 7, name: 'Row' } }
    expect(buildOptions({ preview: preview(), unit: 'lb', dateOrder: 'dmy', choices: {} })).toEqual({})
    expect(buildOptions({ preview: preview({ needs_unit: true, needs_date_order: true }), unit: 'lb', dateOrder: 'dmy', choices }))
      .toEqual({ unit: 'lb', date_order: 'dmy', mapping: { B: 7 } })
    expect(buildOptions({ preview: preview({ needs_unit: true }), unit: null, dateOrder: null, choices: {} })).toEqual({})
  })
  it('previewOptions sends what has been picked', () => {
    expect(previewOptions(null, null)).toEqual({})
    expect(previewOptions('kg', 'mdy')).toEqual({ unit: 'kg', date_order: 'mdy' })
  })
})

describe('warningLine', () => {
  it('words each known code, each flattened detail, and never prints an unknown code', () => {
    const line = (code: string, detail?: string) => warningLine({ code, count: 2, detail }, t)
    expect(line('set_type_flattened', 'dropset')).toBe('settings.data.import.warnings.dropset|2')
    expect(line('set_type_flattened', 'failure')).toBe('settings.data.import.warnings.failure|2')
    expect(line('set_type_flattened', 'amrap')).toBe('settings.data.import.warnings.other|2')
    expect(line('set_type_flattened')).toBe('settings.data.import.warnings.other|2')
    for (const c of ['unreadable_value', 'row_skipped', 'workout_too_large', 'workout_unreadable_date']) {
      expect(line(c)).toBe(`settings.data.import.warnings.${c}|2`)
    }
    const unknown = line('brand_new_code', 'x')
    expect(unknown).toBe('settings.data.import.warnings.unknown|2')
    expect(unknown).not.toContain('brand_new_code')
  })
})

describe('importErrorMessage', () => {
  it('uses the timeout sentence on a timeout and the fallback otherwise', () => {
    const timeout = Object.assign(new Error('timeout of 180000ms exceeded'), { code: 'ECONNABORTED' })
    expect(importErrorMessage(timeout, t, 'settings.data.import.failed')).toBe('settings.data.import.timeout|undefined')
    const coded = { response: { status: 400, data: { error: 'Say the unit.', code: 'IMPORT_UNIT_REQUIRED' } } }
    expect(importErrorMessage(coded, t, 'settings.data.import.failed')).not.toContain('settings.data.import')
  })
  it('a preview timeout says to retry, not that the import may have finished', () => {
    const timeout = Object.assign(new Error('timeout of 60000ms exceeded'), { code: 'ECONNABORTED' })
    expect(previewErrorMessage(timeout, t, 'settings.data.import.failed')).toBe('settings.data.import.previewTimeout|undefined')
  })
})
