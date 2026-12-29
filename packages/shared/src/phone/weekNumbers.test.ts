// The days planned for a week, kept when the setting changes. The numbers themselves are
// changedNumber's; here is which of them are written, and as whose.
import cases from './fixtures/weekNumbers.json'
import { createPhone } from './client'
import { Store } from './store'
import { catalogue } from './testing/catalogue'
import { nodeSource } from './testing/nodeDriver'
import { tempDir } from './testing/temp'
import { addDays } from '../utils/dateUtils'
import { plannedNumberUid, trainingWeeks } from '../utils/trainingWeeks'
import type { WeekNumberDoc } from './weeks'

const temp = tempDir()
const noon = (day: string) => new Date(`${day}T12:00:00`)

async function person(before: number, today: string) {
  const clock = { at: noon(today) }
  const source = nodeSource(temp(`${Math.random()}.db`))
  const phone = createPhone({ source, catalogue: () => catalogue, version: '1', now: () => clock.at })
  await phone.start()
  const api = phone.backend({ onHistoryChanged: () => {} })
  await api.userAPI.updateSettings({ days_per_week: before })
  const train = (day: string) => api.workoutAPI.create({
    name: 'A', started_at: noon(day).toISOString(), duration: 60, exercises: [{ exercise_id: 2, sets: [{ set_number: 1, reps: 8, weight: 50 }] }],
  } as never)
  const rows = async () => {
    const store = new Store(source)
    const docs = await store.read((tx) => tx.list<WeekNumberDoc>('week_number'))
    await store.close()
    return docs
  }
  return { api, phone, clock, train, rows, source }
}

it.each(cases.cases)('$name', async ({ input, answer }) => {
  const { api, train, rows, source } = await person(input.before, input.today)
  for (const day of input.trained) await train(day)
  const store = new Store(source)
  await store.write(async (tx) => {
    for (const [week, days] of input.held as [string, number][]) await tx.derive({ kind: 'week_number', uid: plannedNumberUid(week), day: week, body: { days } })
  })
  await store.close()
  await api.userAPI.updateSettings({ days_per_week: input.days })
  expect((await rows()).map((d) => [d.day, d.body.days, d.edited_at.startsWith('1970') ? 'derived' : 'chosen'])).toEqual(answer)
  expect((await rows()).every((d) => d.uid === plannedNumberUid(d.day!))).toBe(true)
})

it('another setting keeps no number', async () => {
  const { api, train, rows } = await person(3, '2026-01-14')
  await train('2026-01-14')
  await api.userAPI.updateSettings({ weight_unit: 'kg' })
  expect(await rows()).toEqual([])
})

// Made up from a seed, so a failure can be run again.
it('no change alters a week that is over, or takes a plate away', async () => {
  let seed = 7
  const pick = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  for (let history = 0; history < 40; history++) {
    let daysPerWeek = 2 + pick(5)
    let today = addDays('2026-01-05', pick(7))
    const { api, phone, clock, train } = await person(daysPerWeek, today)
    const trained: string[] = []
    const now = async () => trainingWeeks({ trained, today, daysPerWeek, ...(await phone.weeks.held()) })
    for (let change = 0; change < 12; change++) {
      for (let i = pick(12); i > 0; i--) {
        today = addDays(today, 1)
        clock.at = noon(today)
        if (pick(2)) { await train(today); trained.push(today) }
      }
      const before = await now()
      daysPerWeek = 1 + pick(7)
      await api.userAPI.updateSettings({ days_per_week: daysPerWeek })
      const after = await now()
      expect(after.weeks.slice(0, -1)).toEqual(before.weeks.slice(0, -1))
      expect(after.plates).toBe(before.plates)
      expect(after.inARow).toBeGreaterThanOrEqual(before.inARow)
    }
  }
})
