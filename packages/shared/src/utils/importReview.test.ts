import {
  buildMapping, buildOptions, carryChoices, choicesChanged, importCount, initialChoices, previewOptions,
  reviewBlockers, isSkippedWarning, warningLine, warningDetail, warningText, importErrorMessage, previewErrorMessage, blockerKey,
  reviewCounts, acceptSuggestions, suggestionCount, matchHowKey, resultSummary,
} from './importReview'
import { formatDay } from './dateUtils'
import type { Translate } from '../i18n'
import type { ImportPreview, ImportPreviewExercise } from '../types'

const ex = (over: Partial<ImportPreviewExercise>): ImportPreviewExercise => ({
  source_name: 'X', count: 3, workouts: 1, match: null, suggestions: [], new_guess: null, ...over,
})
const preview = (over: Partial<ImportPreview> = {}): ImportPreview => ({
  format: 'set_rows', unit: 'kg', needs_unit: false, needs_distance_unit: false, needs_date_order: false, workouts: 4, sets: 20,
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
  const base = { unit: null, distanceUnit: null, dateOrder: null, choices: {} }
  it('unit, date order, unset exercise, nothing new', () => {
    expect(reviewBlockers({ ...base, preview: preview() })).toEqual([])
    expect(reviewBlockers({ ...base, preview: preview({ needs_unit: true, unit: '' }) })).toEqual(['unit'])
    expect(reviewBlockers({ ...base, unit: 'lb', preview: preview({ needs_unit: true, unit: '' }) })).toEqual([])
    expect(reviewBlockers({ ...base, preview: preview({ needs_distance_unit: true, distance_unit: '' }) })).toEqual(['distance_unit'])
    expect(reviewBlockers({ ...base, distanceUnit: 'mi', preview: preview({ needs_distance_unit: true, distance_unit: '' }) })).toEqual([])
    expect(reviewBlockers({ ...base, preview: preview({ needs_date_order: true }) })).toEqual(['date_order'])
    expect(reviewBlockers({ ...base, dateOrder: 'mdy', preview: preview({ needs_date_order: true }) })).toEqual([])
    expect(reviewBlockers({ ...base, preview: preview(), choices: { A: { kind: 'unset' } } })).toEqual(['exercises'])
    expect(reviewBlockers({ ...base, preview: preview({ workouts: 2, already_imported: 2 }) })).toEqual(['nothing_new'])
  })
  it('a file with nothing new asks nothing else, unless the date order is still open', () => {
    const dupes = { workouts: 2, already_imported: 2 }
    const unset = { A: { kind: 'unset' as const } }
    expect(reviewBlockers({ ...base, choices: unset, preview: preview({ ...dupes, needs_unit: true }) })).toEqual(['nothing_new'])
    expect(reviewBlockers({ ...base, choices: unset, preview: preview({ ...dupes, needs_date_order: true }) })).toEqual(['date_order', 'exercises'])
    expect(reviewBlockers({ ...base, dateOrder: 'dmy', choices: unset, preview: preview({ ...dupes, needs_date_order: true }) })).toEqual(['nothing_new'])
  })
  it('counts what will be imported', () => {
    expect(importCount(preview({ workouts: 5, already_imported: 2 }))).toBe(3)
  })
  it('names a catalog key per blocker', () => {
    expect(blockerKey('date_order')).toBe('settings.data.import.blockers.dateOrder')
    expect(blockerKey('unit')).toBe('settings.data.import.blockers.unit')
    expect(blockerKey('distance_unit')).toBe('settings.data.import.blockers.distanceUnit')
  })
})

describe('buildOptions', () => {
  it('sends unit and date_order only when the preview asked', () => {
    const choices = { B: { kind: 'existing' as const, id: 7, name: 'Row' } }
    expect(buildOptions({ preview: preview(), unit: 'lb', distanceUnit: 'mi', dateOrder: 'dmy', choices: {} })).toEqual({})
    expect(buildOptions({ preview: preview({ needs_unit: true, needs_distance_unit: true, needs_date_order: true }), unit: 'lb', distanceUnit: 'mi', dateOrder: 'dmy', choices }))
      .toEqual({ unit: 'lb', distance_unit: 'mi', date_order: 'dmy', mapping: { B: 7 } })
    expect(buildOptions({ preview: preview({ needs_unit: true }), unit: null, distanceUnit: null, dateOrder: null, choices: {} })).toEqual({})
  })
  it('previewOptions sends what has been picked', () => {
    expect(previewOptions(null, null)).toEqual({})
    expect(previewOptions('kg', 'mdy')).toEqual({ unit: 'kg', date_order: 'mdy' })
    expect(previewOptions('kg', 'mdy', 'mi')).toEqual({ unit: 'kg', date_order: 'mdy', distance_unit: 'mi' })
  })
})

describe('warningLine', () => {
  it('words each known code, each flattened detail, and never prints an unknown code', () => {
    const line = (code: string, detail?: string) => warningLine({ code, count: 2, detail }, t)
    expect(line('set_type_flattened', 'dropset')).toBe('settings.data.import.warnings.dropset|2')
    expect(line('set_type_flattened', 'failure')).toBe('settings.data.import.warnings.failure|2')
    expect(line('set_type_flattened', 'amrap')).toBe('settings.data.import.warnings.other|2')
    expect(line('set_type_flattened')).toBe('settings.data.import.warnings.other|2')
    for (const c of ['unreadable_value', 'row_skipped', 'workout_too_large', 'workout_unreadable_date', 'workout_date_out_of_range']) {
      expect(line(c)).toBe(`settings.data.import.warnings.${c}|2`)
    }
    const unknown = line('brand_new_code', 'x')
    expect(unknown).toBe('settings.data.import.warnings.unknown|2')
    expect(unknown).not.toContain('brand_new_code')
  })
})

describe('warningDetail', () => {
  const tt = ((key: string, o?: Record<string, unknown>) => `${key}|${JSON.stringify(o)}`) as unknown as Translate
  const detail = (code: string, d?: string) => warningDetail({ code, count: 2, detail: d }, tt)
  const P = 'settings.data.import.warnings'
  it('points at the first value, row, duration, date or workout', () => {
    expect(detail('unreadable_value', 'weight: line 4')).toBe(`${P}.first.field|{"field":"${P}.fields.weight|undefined","n":4}`)
    expect(detail('unreadable_value', 'rpe: line 12')).toContain('fields.rpe')
    expect(detail('unreadable_value', 'duration: 1h ish')).toBe(`${P}.first.duration|{"text":"1h ish"}`)
    expect(detail('row_skipped', 'line 9')).toBe(`${P}.first.line|{"n":9}`)
    expect(detail('workout_unreadable_date', 'sometime')).toBe(`${P}.first.date|{"text":"sometime"}`)
    expect(detail('workout_date_out_of_range', '1900-01-05 10:00:00')).toBe(`${P}.first.date|{"text":"1900-01-05 10:00:00"}`)
    expect(detail('workout_too_large', 'Leg Day 2024-03-05')).toBe(`${P}.first.workout|{"title":"Leg Day","date":"Mar 5, 2024"}`.replace('Mar 5, 2024', formatDay('2024-03-05', 'monthDayYear')))
  })
  it('clips long file text', () => {
    const out = detail('workout_unreadable_date', 'x'.repeat(100))
    expect(out).toContain(`${'x'.repeat(39)}…`)
    expect(out).not.toContain('x'.repeat(41))
  })
  it('says nothing for set types, unknown codes or shapes it does not know', () => {
    expect(detail('set_type_flattened', 'dropset')).toBe('')
    expect(detail('brand_new_code', 'line 3')).toBe('')
    expect(detail('unreadable_value', 'something else')).toBe('')
    expect(detail('row_skipped', 'somewhere')).toBe('')
    expect(detail('workout_too_large', 'no date here')).toBe('')
    expect(detail('workout_too_large', 'Leg Day 2024-99-99')).toBe('')
    expect(detail('unreadable_value')).toBe('')
  })
  it('warningText adds the detail after the sentence, or leaves the sentence alone', () => {
    expect(warningText({ code: 'row_skipped', count: 2, detail: 'line 9' }, t)).toBe(`${P}.row_skipped|2. ${P}.first.line|undefined`)
    expect(warningText({ code: 'brand_new_code', count: 2, detail: 'x' }, t)).toBe(`${P}.unknown|2`)
  })
})

describe('isSkippedWarning', () => {
  it('is true for what was not imported, false for a changed set type or an unknown code', () => {
    for (const code of ['unreadable_value', 'row_skipped', 'workout_too_large', 'workout_unreadable_date']) expect(isSkippedWarning({ code, count: 1 })).toBe(true)
    expect(isSkippedWarning({ code: 'set_type_flattened', count: 1, detail: 'dropset' })).toBe(false)
    expect(isSkippedWarning({ code: 'brand_new_code', count: 1 })).toBe(false)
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

describe('reviewCounts', () => {
  it('splits the choices into matched (match or existing), created and needs', () => {
    expect(reviewCounts({
      A: { kind: 'match' }, B: { kind: 'existing', id: 1, name: 'x' }, C: { kind: 'new', ...guess }, D: { kind: 'unset' }, E: { kind: 'unset' },
    })).toEqual({ matched: 2, created: 1, needs: 2 })
    expect(reviewCounts({})).toEqual({ matched: 0, created: 0, needs: 0 })
  })
})

describe('acceptSuggestions and suggestionCount', () => {
  const p = preview({
    exercises: [
      ex({ source_name: 'A', suggestions: [{ id: 1, name: 'One' }, { id: 2, name: 'Two' }] }),
      ex({ source_name: 'B' }),
      ex({ source_name: 'C', suggestions: [{ id: 3, name: 'Three' }] }),
    ],
  })
  it('sets only unset rows that have a suggestion, to the first one, and leaves the rest alone', () => {
    const choices = { A: { kind: 'unset' as const }, B: { kind: 'unset' as const }, C: { kind: 'new' as const, ...guess } }
    expect(suggestionCount(p, choices)).toBe(1)
    expect(acceptSuggestions(p, choices)).toEqual({
      A: { kind: 'existing', id: 1, name: 'One' }, B: { kind: 'unset' }, C: { kind: 'new', ...guess },
    })
    expect(choices.A).toEqual({ kind: 'unset' })
  })
  it('a row absent from the choices counts as unset', () => {
    expect(suggestionCount(p, {})).toBe(2)
  })
})

describe('matchHowKey', () => {
  it('names a key for each known how and none for an unknown or missing one', () => {
    expect(matchHowKey('exact')).toBeNull()
    expect(matchHowKey('alias')).toBeNull()
    expect(matchHowKey('normalised')).toBe('settings.data.import.match.normalised')
    expect(matchHowKey('custom')).toBe('settings.data.import.match.custom')
    expect(matchHowKey('fuzzy')).toBeNull()
    expect(matchHowKey('toString')).toBeNull()
    expect(matchHowKey(undefined)).toBeNull()
  })
})

describe('resultSummary', () => {
  const exs = [
    ex({ source_name: 'S1', count: 1 }),
    ex({ source_name: 'Bench (Barbell)', count: 50, match: { id: 7, name: 'Barbell Bench Press', how: 'alias' } }),
    ex({ source_name: 'Fly', count: 40, new_guess: guess }),
    ex({ source_name: 'Zz', count: 30 }),
    ex({ source_name: 'Pull', count: 20 }),
    ex({ source_name: 'Row', count: 10 }),
    ex({ source_name: 'Squat', count: 5, match: { id: 2, name: 'Squat', how: 'exact' } }),
  ]
  const choices = {
    S1: { kind: 'unset' as const },
    'Bench (Barbell)': { kind: 'match' as const },
    Fly: { kind: 'new' as const, ...guess },
    Zz: { kind: 'existing' as const, id: 9, name: 'Zottman Curl' },
    Pull: { kind: 'unset' as const },
    Row: { kind: 'unset' as const },
    Squat: { kind: 'match' as const },
  }
  it('keeps the range and months, and the top five by sets named by what each resolved to', () => {
    const r = resultSummary(preview({ exercises: exs, months: [{ month: '2026-01', workouts: 2 }] }), choices)
    expect(r.first_date).toBe('2026-01-01')
    expect(r.months).toEqual([{ month: '2026-01', workouts: 2 }])
    expect(r.top).toEqual([
      { id: 7, name: 'Barbell Bench Press', sets: 50 },
      { name: 'Fly', sets: 40 },
      { id: 9, name: 'Zottman Curl', sets: 30 },
      { name: 'Pull', sets: 20 },
      { name: 'Row', sets: 10 },
    ])
  })
  it('file names resolved to one exercise are one row, their sets summed', () => {
    const r = resultSummary(
      preview({ exercises: [
        ex({ source_name: 'Bench A', count: 10, match: { id: 7, name: 'Bench Press', how: 'exact' } }),
        ex({ source_name: 'Bench B', count: 15 }),
        ex({ source_name: 'Row', count: 12 }),
      ] }),
      { 'Bench A': { kind: 'match' }, 'Bench B': { kind: 'existing', id: 7, name: 'Bench Press' }, Row: { kind: 'unset' } },
    )
    expect(r.top).toEqual([{ id: 7, name: 'Bench Press', sets: 25 }, { name: 'Row', sets: 12 }])
  })
  it('an older server without months gives an empty list', () => {
    expect(resultSummary(preview(), {}).months).toEqual([])
  })
})
