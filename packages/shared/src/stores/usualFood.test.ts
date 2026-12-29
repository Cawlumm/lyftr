import { createUsualFoodStore, USUAL_FOOD_KEY } from './usualFood'
import { createMemoryStorage } from '../testing/memoryStorage'
import { mealForHour } from '../utils/food'

const me = { user_id: 1, server_url: 'https://a.test' }
const oats = { name: 'Oats', calories: 420, protein: 1, carbs: 2, fat: 3, fiber: 0, servings: 1 }
const answer = (user_id = 1) => ({ user_id, date: '2026-05-02', hour: 8, usual: [oats], yesterday: [oats], own: [] })

function client(usual: jest.Mock, list = jest.fn()) {
  return { foodAPI: { usual, list }, savedFoodsAPI: { list: jest.fn().mockResolvedValue([]) } } as any
}

it('keeps the answer on the phone and reads it back with no signal', async () => {
  const storage = createMemoryStorage()
  await createUsualFoodStore(client(jest.fn().mockResolvedValue(answer())), storage, () => me).getState().sync('2026-05-02', 8)
  const offline = createUsualFoodStore(client(jest.fn().mockRejectedValue(new Error('offline'))), storage, () => me)
  await offline.getState().sync('2026-05-02', 8)
  expect(offline.getState().usual).toEqual([expect.objectContaining(oats)])
  expect(offline.getState().yesterday).toEqual([expect.objectContaining(oats)])
})

it("never shows another account's copy or answer", async () => {
  const storage = createMemoryStorage()
  await createUsualFoodStore(client(jest.fn().mockResolvedValue(answer())), storage, () => me).getState().sync('2026-05-02', 8)
  const other = createUsualFoodStore(client(jest.fn().mockResolvedValue(answer(1))), storage, () => ({ ...me, user_id: 2 }))
  await other.getState().sync('2026-05-02', 8)
  expect(other.getState().usual).toEqual([])
})

it('forgets the kept copy at sign-out', async () => {
  const storage = createMemoryStorage()
  const store = createUsualFoodStore(client(jest.fn().mockResolvedValue(answer())), storage, () => me)
  await store.getState().sync('2026-05-02', 8)
  store.getState().forget()
  await new Promise((r) => setTimeout(r, 0))
  expect(await storage.get(USUAL_FOOD_KEY)).toBeNull()
})

it('stands on the two days an older server can list', async () => {
  const list = jest.fn((day: string) => Promise.resolve([{ ...oats, name: day }]))
  const store = createUsualFoodStore(client(jest.fn().mockRejectedValue({ response: { status: 404 } }), list as any), createMemoryStorage(), () => me)
  await store.getState().sync('2026-03-01', 8)
  expect(store.getState().yesterday[0].name).toBe('2026-02-28')
  expect(store.getState().usual[0].name).toBe('2026-03-01')
})

it('splits the day into meals by the hour', () => {
  expect([mealForHour(8), mealForHour(11), mealForHour(20), mealForHour(21)]).toEqual(['breakfast', 'lunch', 'dinner', 'snacks'])
})
