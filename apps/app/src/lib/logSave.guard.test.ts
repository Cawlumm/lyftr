import { offenders } from '../testing/sourceScan'

// A weigh-in or food log has one way to be saved: through the log outbox. A screen that calls
// the API itself skips it: with no signal the entry is lost, and a lost response makes a
// duplicate. Only the outbox's own binding sends them.
it('only the log outbox binding calls weightAPI.log and foodAPI.log', () => {
  const allowed = (p: string) => p === 'src/lib/lyftr.ts'
  expect(offenders([/weightAPI\.log\(/, /foodAPI\.log\(/]).filter((p) => !allowed(p))).toEqual([])
})

// A weigh-in takes the place of the one its day holds, so a new one goes through the hook that
// looks at the day and asks first.
it('every weigh-in is saved through the asking hook, every food log through addFood', () => {
  expect(offenders([/saveWeightLog\(/]).filter((p) => !/lib[\\/](saveLog|useWeighInSave)\.ts$/.test(p))).toEqual([])
  const asking = offenders([/useWeighInSave\(/])
  for (const re of [/weight[\\/]index\.tsx$/, /QuickWeighInSheet\.tsx$/]) {
    expect(asking.some((p) => re.test(p))).toBe(true)
  }
  expect(offenders([/saveFoodLog\(/]).some((p) => /lib[\\/]addFood\.ts$/.test(p))).toBe(true)
})
