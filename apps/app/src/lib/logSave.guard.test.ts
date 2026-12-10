import { offenders } from '../testing/sourceScan'

// A weigh-in or food log has one way to be saved: through the log outbox. A screen that calls
// the API itself skips it: with no signal the entry is lost, and a lost response makes a
// duplicate. Only the outbox's own binding sends them.
it('only the log outbox binding calls weightAPI.log and foodAPI.log', () => {
  const allowed = (p: string) => p === 'src/lib/lyftr.ts'
  expect(offenders([/weightAPI\.log\(/, /foodAPI\.log\(/]).filter((p) => !allowed(p))).toEqual([])
})

it('the screens save through saveLog', () => {
  const callers = offenders([/saveWeightLog\(/, /saveFoodLog\(/])
  for (const re of [/weight[\\/]index\.tsx$/, /QuickWeighInSheet\.tsx$/, /nutrition[\\/]log\.tsx$/]) {
    expect(callers.some((p) => re.test(p))).toBe(true)
  }
})
