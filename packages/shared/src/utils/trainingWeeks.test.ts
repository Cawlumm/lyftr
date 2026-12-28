import cases from './trainingWeeks.fixtures.json'
import { runCases, type CaseFile } from '../phone/cases/runner'
import { addDays } from './dateUtils'
import {
  changedNumber, MOST_PAUSED, pauseRefusal, plannedNumber, trainingWeeks,
  type PlannedNumber, type TrainingWeeks, type TrainingWeeksInput,
} from './trainingWeeks'

runCases(cases as CaseFile<TrainingWeeksInput, TrainingWeeks>, trainingWeeks)

const MON = '2026-01-05'
const NEXT = '2026-01-12'
const from3: PlannedNumber[] = [{ week: MON, days: 3 }]
const change = (days: number, over: Partial<TrainingWeeksInput> = {}) =>
  changedNumber({ numbers: from3, trained: [MON], today: '2026-01-07', ...over }, days)

describe('changing the planned number', () => {
  it('fewer days count at once', () => expect(change(2)).toEqual([{ week: MON, days: 2 }]))

  it('more days count from next Monday', () =>
    expect(change(5)).toEqual([{ week: MON, days: 3 }, { week: NEXT, days: 5 }]))

  it('a second thought in the same week replaces what was to come', () => {
    const numbers = [...from3, { week: NEXT, days: 5 }]
    expect(change(2, { numbers })).toEqual([{ week: MON, days: 2 }, { week: NEXT, days: 2 }])
  })

  it('never goes under what the week already has', () => {
    const trained = [MON, '2026-01-06', '2026-01-07']
    const rows = change(1, { trained })
    expect(rows).toEqual([{ week: MON, days: 3 }, { week: NEXT, days: 1 }])
    expect(trainingWeeks({ trained, today: '2026-01-07', numbers: rows }).plates).toBe(3)
  })

  it('before the first workout an answer corrected holds at once', () =>
    expect(change(5, { trained: [] })).toEqual([{ week: MON, days: 5 }]))

  it('a phone that kept no number yet writes down the old one with the new', () =>
    expect(change(6, { numbers: [], daysPerWeek: 4 })).toEqual([{ week: MON, days: 4 }, { week: NEXT, days: 6 }]))
})

it('the number of a week is the last one from before it', () => {
  const numbers = [{ week: '2026-02-02', days: 4 }, ...from3]
  expect(['2025-12-29', MON, '2026-01-26', '2026-02-02', '2026-03-02'].map((w) => plannedNumber(numbers, w))).toEqual([3, 3, 3, 4, 4])
})

describe('a pause', () => {
  const today = '2026-04-20'
  it.each([
    ['ill until yesterday', { from: '2026-04-13', to: '2026-04-19' }, null],
    ['from today, with no end', { from: today }, null],
    ['all 90 days', { from: '2026-01-05', to: addDays('2026-01-05', MOST_PAUSED - 1) }, null],
    ['a day more', { from: '2026-01-05', to: addDays('2026-01-05', MOST_PAUSED) }, 'tooLong'],
    ['the wrong way round', { from: '2026-04-19', to: '2026-04-13' }, 'order'],
    ['a day still to come', { from: '2026-04-21' }, 'later'],
    ['begun long ago and never ended', { from: '2025-12-01' }, 'tooOld'],
  ])('%s', (_name, pause, refused) => expect(pauseRefusal(pause, today)).toBe(refused))
})

// Whatever the history: one more workout today never takes anything away, and the days inside a week do not matter.
it('training is never worse than not training, on any day of the week', () => {
  let seed = 7
  const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n }
  for (let run = 0; run < 400; run++) {
    const today = addDays(MON, 40 + random(40))
    const trained = Array.from({ length: random(40) }, () => addDays(MON, random(80))).filter((d) => d <= today)
    const numbers = [{ week: MON, days: 1 + random(6) }, { week: addDays(MON, 7 * (1 + random(8))), days: 1 + random(6) }]
    if (!trained.length) continue
    const before = trainingWeeks({ trained, today, numbers })
    const after = trainingWeeks({ trained: [...trained, today], today, numbers })
    expect(after.plates).toBeGreaterThanOrEqual(before.plates)
    expect(after.inARow).toBeGreaterThanOrEqual(before.inARow)
    expect(Number(after.spare)).toBeGreaterThanOrEqual(Number(before.spare))
    expect(after.toSpare).toBeLessThanOrEqual(before.toSpare)
  }
})
