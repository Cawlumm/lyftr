import { apiSetToForm, formSetToReq, newFormSet, removeFormSet, formSummary, exerciseFractions, fmtClock, nextIncompleteSet, formatElapsed, restLabel, numericRange, setOrdinals, setProgress, exerciseDone, sessionProgress, RPE_CHOICES, formatRpe, normaliseRpe, setFormSetWarmup, setFormSetRpe, type FormSet } from './workoutSets'

describe('exerciseFractions', () => {
  const sets = (...done: boolean[]) => ({ sets: done.map((completed) => ({ completed })) })
  it('gives each exercise the share of its sets completed', () => {
    expect(exerciseFractions([sets(true, true, true), sets(true, false, false), sets(false, false)]))
      .toEqual([1, 1 / 3, 0])
  })
  it('treats an exercise with no sets as empty, not NaN', () => {
    expect(exerciseFractions([{ sets: [] }])).toEqual([0])
  })
  it('is empty for no exercises', () => {
    expect(exerciseFractions([])).toEqual([])
  })
})

describe('fmtClock', () => {
  it('formats seconds as m:ss with zero-padding', () => {
    expect(fmtClock(90)).toBe('1:30')
    expect(fmtClock(5)).toBe('0:05')
    expect(fmtClock(600)).toBe('10:00')
    expect(fmtClock(0)).toBe('0:00')
  })
})

describe('nextIncompleteSet', () => {
  it('returns the first not-completed set after the given index', () => {
    const sets = [{ completed: true }, { completed: false }, { completed: false }]
    expect(nextIncompleteSet(sets, 0)).toBe(1)
  })

  it('returns -1 when every set after the index is completed', () => {
    expect(nextIncompleteSet([{ completed: false }, { completed: true }], 0)).toBe(-1)
  })

  it('returns -1 for an empty list', () => {
    expect(nextIncompleteSet([], 0)).toBe(-1)
  })
})

describe('formatElapsed', () => {
  it('zero-pads the minute so the digits do not jump past 9:59', () => {
    expect(formatElapsed(0)).toBe('00:00')
    expect(formatElapsed(90)).toBe('01:30')
    expect(formatElapsed(599)).toBe('09:59')
    expect(formatElapsed(600)).toBe('10:00')
  })

  it('adds an hours part only once past an hour', () => {
    expect(formatElapsed(3599)).toBe('59:59')
    expect(formatElapsed(3600)).toBe('1:00:00')
    expect(formatElapsed(3661)).toBe('1:01:01')
  })
})

describe('restLabel', () => {
  it('collapses whole minutes', () => {
    expect(restLabel(60)).toBe('1m')
    expect(restLabel(180)).toBe('3m')
  })

  it('keeps anything else in seconds', () => {
    expect(restLabel(90)).toBe('90s')
    expect(restLabel(45)).toBe('45s')
    expect(restLabel(0)).toBe('0s')
  })
})

describe('numericRange', () => {
  it('shows a single value when every set matches', () => {
    expect(numericRange([8, 8, 8])).toBe('8')
  })

  it('shows low–high when they differ', () => {
    expect(numericRange([12, 8, 10])).toBe('8–12')
  })

  it('shows an em dash for no values', () => {
    expect(numericRange([])).toBe('—')
  })
})

describe('set form mapping', () => {
  const full = { set_number: 2, reps: 5, weight: 225, duration: 90, distance: 400, rpe: 8.5, is_warmup: true }

  it('round-trips duration, distance, rpe and is_warmup through form and back', () => {
    for (const unit of ['lbs', 'kg']) {
      const form = apiSetToForm(full, unit)
      expect(form).toMatchObject({ duration: 90, distance: 400, rpe: 8.5, is_warmup: true })
      const req = formSetToReq(form, unit)
      expect(req).toMatchObject({ set_number: 2, reps: 5, duration: 90, distance: 400, rpe: 8.5, is_warmup: true })
      expect(req.weight).toBeCloseTo(225, 6)
    }
  })

  it('leaves absent fields absent, never 0', () => {
    const form = apiSetToForm({ set_number: 1, reps: 8, weight: 100 }, 'lbs')
    expect(Object.keys(form).sort()).toEqual(['origLbs', 'reps', 'set_number', 'weight'])
    expect(Object.keys(formSetToReq(form, 'lbs')).sort()).toEqual(['reps', 'set_number', 'weight'])
  })

  it('keeps an explicit is_warmup=false', () => {
    expect(apiSetToForm({ set_number: 1, reps: 1, weight: 1, is_warmup: false }, 'lbs').is_warmup).toBe(false)
  })

  it('a new set is not a warm-up and carries no other extras', () => {
    expect(newFormSet(3)).toEqual({ set_number: 3, reps: 0, weight: 0, is_warmup: false })
  })
})

describe('untouched weights', () => {
  it('shows a rounded kg value but saves the exact stored lbs', () => {
    const form = apiSetToForm({ set_number: 1, reps: 5, weight: 100 }, 'kg')
    expect(form.weight).toBe(45.4)
    const req = formSetToReq(form, 'kg')
    expect(req.weight).toBe(100)
    expect(req).not.toHaveProperty('origLbs')
  })

  it('keeps an odd lbs value exact in lb too', () => {
    const form = apiSetToForm({ set_number: 1, reps: 5, weight: 45.25 }, 'lb')
    expect(formSetToReq(form, 'lb').weight).toBe(45.25)
  })

  it('converts once the user changes the weight', () => {
    const form = { ...apiSetToForm({ set_number: 1, reps: 5, weight: 100 }, 'kg'), weight: 50 }
    expect(formSetToReq(form, 'kg').weight).toBeCloseTo(110.231, 3)
  })

  it('a hand-made set converts as before', () => {
    expect(formSetToReq({ ...newFormSet(1), weight: 50 }, 'kg').weight).toBeCloseTo(110.231, 3)
  })
})

describe('removeFormSet', () => {
  const sets = [1, 2, 3].map((n) => newFormSet(n))
  it('renumbers so the next added set is unique', () => {
    const left = removeFormSet(sets, 1)
    expect(left.map((s) => s.set_number)).toEqual([1, 2])
  })
  it('renumbers around a warm-up like any other set', () => {
    const mixed = [{ ...newFormSet(1), is_warmup: true }, newFormSet(2), newFormSet(3)]
    const left = removeFormSet(mixed, 1)
    expect(left.map((s) => [s.set_number, s.is_warmup])).toEqual([[1, true], [2, false]])
  })
  it('removing the last leaves numbers alone', () => {
    expect(removeFormSet(sets, 2).map((s) => s.set_number)).toEqual([1, 2])
  })
})

describe('formSummary', () => {
  const set = (reps: number, weight: number, is_warmup = false) => ({ ...newFormSet(1), reps, weight, is_warmup })
  it('counts working sets and sums reps x weight, excluding warm-ups', () => {
    const s = formSummary([{ sets: [set(10, 20, true), set(5, 100), set(5, 100)] }, { sets: [set(10, 50)] }], 'lb')
    expect(s).toEqual({ exerciseCount: 2, setCount: 3, volume: 1500 })
  })
  it('uses an edited weight, not the seeded one', () => {
    const form = { ...apiSetToForm({ set_number: 1, reps: 10, weight: 100 }, 'lbs'), weight: 150 }
    expect(formSummary([{ sets: [form] }], 'lbs').volume).toBe(1500)
  })
  it('has no volume for empty sets', () => {
    expect(formSummary([{ sets: [newFormSet(1)] }], 'lb').volume).toBe(0)
  })
  it('reports volume in kg', () => {
    const form = apiSetToForm({ set_number: 1, reps: 10, weight: 100 }, 'kg')
    expect(formSummary([{ sets: [form] }], 'kg').volume).toBe(454)
  })
})

describe('set counting with warm-ups', () => {
  const w = (completed: boolean) => ({ completed, is_warmup: true })
  const s = (completed: boolean) => ({ completed, is_warmup: false })

  it('setOrdinals numbers warm-ups and working sets separately, positions untouched', () => {
    expect(setOrdinals([w(false), s(false), w(false), s(false), s(false)])).toEqual([
      { warmup: true, ordinal: 1 }, { warmup: false, ordinal: 1 }, { warmup: true, ordinal: 2 },
      { warmup: false, ordinal: 2 }, { warmup: false, ordinal: 3 },
    ])
    expect(setOrdinals([])).toEqual([])
  })

  it('setProgress counts working sets only', () => {
    expect(setProgress([w(true), s(true), s(false)])).toEqual({ done: 1, total: 2 })
    expect(setProgress([w(true)])).toEqual({ done: 0, total: 0 })
  })

  it('exerciseDone needs every working set; a warm-up-only exercise needs all of its sets', () => {
    expect(exerciseDone([w(false), s(true)])).toBe(true)
    expect(exerciseDone([w(true), s(false)])).toBe(false)
    expect(exerciseDone([w(true), w(false)])).toBe(false)
    expect(exerciseDone([w(true), w(true)])).toBe(true)
    expect(exerciseDone([])).toBe(false)
  })

  it('sessionProgress sums working sets across exercises', () => {
    expect(sessionProgress([{ sets: [w(true), s(true), s(false)] }, { sets: [s(true)] }, { sets: [w(true)] }])).toEqual({ done: 2, total: 3 })
  })

  it('exerciseFractions ignores warm-ups unless that is all there is', () => {
    expect(exerciseFractions([{ sets: [w(true), s(true), s(false)] }, { sets: [w(true), w(false)] }, { sets: [] }])).toEqual([0.5, 0.5, 0])
  })
})

describe('RPE', () => {
  it('offers 6 to 10 in half steps', () => {
    expect(RPE_CHOICES[0]).toBe(6)
    expect(RPE_CHOICES[RPE_CHOICES.length - 1]).toBe(10)
    expect(RPE_CHOICES).toHaveLength(9)
  })

  it('formatRpe is empty when unset and drops a trailing .0 (en-US)', () => {
    expect(formatRpe(undefined)).toBe('')
    expect(formatRpe(0)).toBe('')
    expect(formatRpe(8)).toBe('8')
    expect(formatRpe(8.5)).toBe('8.5')
  })
})

describe('form set helpers for warm-up and RPE', () => {
  const base: FormSet[] = [{ set_number: 1, reps: 5, weight: 100 }, { set_number: 2, reps: 5, weight: 100, rpe: 8 }]

  it('normaliseRpe rounds to a half step, clamps to 0..10, and 0 or junk is unset', () => {
    expect(normaliseRpe(8.3)).toBe(8.5)
    expect(normaliseRpe(14)).toBe(10)
    expect(normaliseRpe(-2)).toBeUndefined()
    expect(normaliseRpe(0)).toBeUndefined()
    expect(normaliseRpe(NaN)).toBeUndefined()
    expect(normaliseRpe(undefined)).toBeUndefined()
  })

  it('apiSetToForm clamps an old out-of-range RPE so a save cannot 400', () => {
    const form = (rpe: number) => apiSetToForm({ id: 1, set_number: 1, reps: 5, weight: 100, rpe } as never, 'lbs')
    expect(form(11.5).rpe).toBe(10)
    expect(form(8.5).rpe).toBe(8.5)
    expect('rpe' in form(0)).toBe(false)
  })

  it('setFormSetWarmup flips one set and leaves numbering alone', () => {
    const out = setFormSetWarmup(base, 0, true)
    expect(out.map((s) => s.set_number)).toEqual([1, 2])
    expect(out[0].is_warmup).toBe(true)
    expect(out[1]).toBe(base[1])
  })

  it('setFormSetRpe sets, rounds and clears (no key, never 0)', () => {
    expect(setFormSetRpe(base, 0, 7.8)[0].rpe).toBe(8)
    expect('rpe' in setFormSetRpe(base, 1, undefined)[1]).toBe(false)
    expect('rpe' in setFormSetRpe(base, 1, 0)[1]).toBe(false)
  })
})
