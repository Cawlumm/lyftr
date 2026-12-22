import { foodOverTime } from './foodOverTime'

const day = (date: string, calories: number) => ({ date, calories, protein: 100, carbs: 200, fat: 50 })

it('leaves a day with nothing written as a gap, and out of the average', () => {
  const { bowls, average } = foodOverTime([day('2026-03-01', 2000), day('2026-03-03', 2400), day('2026-03-04', 500)], '2026-03-04', 'weeks')
  expect(bowls).toHaveLength(14)
  expect(bowls.slice(-4).map((b) => b.kcal)).toEqual([2000, null, 2400, 500])
  // Today is still going: not in the average beside other days.
  expect(average?.kcal).toBe(2200)
  expect(average?.fiber).toBeNull()
})

it('gives a week one bowl over a longer stretch, ending today', () => {
  const { bowls } = foodOverTime([day('2026-03-28', 2000), day('2026-03-29', 3000), day('2026-03-31', 100), day('2025-01-01', 9000)], '2026-03-31', 'month')
  expect(bowls).toHaveLength(4)
  expect(bowls[3]).toEqual({ from: '2026-03-25', to: '2026-03-31', kcal: 2500 })
  expect(bowls[0].kcal).toBeNull()
})

it('has no average without a day, and shows today when it is the only one', () => {
  expect(foodOverTime([], '2026-03-31', 'quarter').average).toBeNull()
  expect(foodOverTime([], '2026-03-31', 'quarter').bowls).toHaveLength(13)
  expect(foodOverTime([day('2026-03-31', 640)], '2026-03-31', 'weeks').average?.kcal).toBe(640)
})
