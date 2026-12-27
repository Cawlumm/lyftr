import { fmtClock, nextIncompleteSet, formatElapsed, formatElapsedShort, restLabel, numericRange, setOrdinals, setProgress, exerciseDone, sessionProgress, RPE_CHOICES, formatRpe, normaliseRpe } from './workoutSets'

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

describe('formatElapsedShort', () => {
  it('always fits the round button', () => {
    expect([59 * 60 + 59, 3600, 3600 + 5 * 60 + 12, 19 * 3600 + 120].map(formatElapsedShort)).toEqual(['59:59', '1h 00', '1h 05', '19h'])
  })
})
