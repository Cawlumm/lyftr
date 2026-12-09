import { apiSetToForm, formSetToReq, newFormSet, exerciseFractions, fmtClock, nextIncompleteSet, formatElapsed, restLabel, numericRange } from './workoutSets'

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
    expect(Object.keys(form).sort()).toEqual(['reps', 'set_number', 'weight'])
    expect(Object.keys(formSetToReq(form, 'lbs')).sort()).toEqual(['reps', 'set_number', 'weight'])
  })

  it('keeps an explicit is_warmup=false', () => {
    expect(apiSetToForm({ set_number: 1, reps: 1, weight: 1, is_warmup: false }, 'lbs').is_warmup).toBe(false)
  })

  it('a new set is not a warm-up and carries no other extras', () => {
    expect(newFormSet(3)).toEqual({ set_number: 3, reps: 0, weight: 0, is_warmup: false })
  })
})
