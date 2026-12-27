import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { client, useAuthStore, useLogOutbox, useServerStore } from './lyftr'
import { addFoods, removeFood, useFoodNotice } from './addFood'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

const oats = { name: 'Oats', calories: 420, protein: 1, carbs: 2, fat: 3, fiber: 0, servings: 1 }
const eggs = { ...oats, name: 'Eggs', calories: 190 }

beforeEach(async () => {
  jest.restoreAllMocks()
  await mockAsyncStorage.clear()
  useAuthStore.setState({ user: { id: 7 } as any, isAuthenticated: true })
  useServerStore.setState({ serverUrl: 'https://s.example' })
  useLogOutbox.setState({ entries: [] })
  useFoodNotice.getState().clear()
})

it('several foods: one notice, and one Undo takes all of them back', async () => {
  let id = 10
  jest.spyOn(client.foodAPI, 'log').mockImplementation(async (p: any) => ({ ...p, id: ++id }))
  const del = jest.spyOn(client.foodAPI, 'delete').mockResolvedValue({} as any)
  await addFoods([oats, eggs], { meal: 'lunch', day: '2026-05-02' })
  expect(useFoodNotice.getState().notice).toMatchObject({ kind: 'added', count: 2, meal: 'lunch', queued: false })
  await useFoodNotice.getState().notice!.undo!()
  expect(del.mock.calls.map((c) => c[0]).sort()).toEqual([11, 12])
})

it('a removal that is undone is written again at the time it was eaten', async () => {
  const log = jest.spyOn(client.foodAPI, 'log').mockImplementation(async (p: any) => ({ ...p, id: 2 }))
  jest.spyOn(client.foodAPI, 'delete').mockResolvedValue({} as any)
  const entry = { ...oats, id: 1, meal: 'breakfast' as const, logged_at: '2026-05-02T07:30:00.000Z', logged_on: '2026-05-02' }
  await removeFood(entry)
  await useFoodNotice.getState().notice!.undo!()
  expect(log).toHaveBeenCalledWith(expect.objectContaining({ name: 'Oats', logged_at: entry.logged_at, logged_on: entry.logged_on }))
})

it('an add still on its way is taken back when it lands', async () => {
  jest.useFakeTimers()
  let land!: (v: any) => void
  jest.spyOn(client.foodAPI, 'log').mockImplementation(() => new Promise((r) => { land = r }))
  const del = jest.spyOn(client.foodAPI, 'delete').mockResolvedValue({} as any)
  const adding = addFoods([oats], { meal: 'lunch', day: '2026-05-02' })
  await jest.advanceTimersByTimeAsync(4000)
  await adding
  await useFoodNotice.getState().notice!.undo!()
  expect(del).not.toHaveBeenCalled()
  const before = useFoodNotice.getState().changed
  land({ id: 41 })
  await jest.advanceTimersByTimeAsync(0)
  expect(del).toHaveBeenCalledWith(41)
  expect(useFoodNotice.getState().changed).toBeGreaterThan(before)
  jest.useRealTimers()
})

it('an Undo after a slow save has landed deletes what it wrote', async () => {
  jest.useFakeTimers()
  let land!: (v: any) => void
  jest.spyOn(client.foodAPI, 'log').mockImplementation(() => new Promise((r) => { land = r }))
  const del = jest.spyOn(client.foodAPI, 'delete').mockResolvedValue({} as any)
  const adding = addFoods([oats], { meal: 'lunch', day: '2026-05-02' })
  await jest.advanceTimersByTimeAsync(4000)
  await adding
  land({ id: 52 })
  await jest.advanceTimersByTimeAsync(0)
  expect(useLogOutbox.getState().entries).toHaveLength(0)
  await useFoodNotice.getState().notice!.undo!()
  expect(del).toHaveBeenCalledWith(52)
  jest.useRealTimers()
})

it('one refused food keeps the others, hands back only itself, and one Undo covers the kept', async () => {
  jest.spyOn(client.foodAPI, 'log').mockImplementation(async (p: any) => {
    if (p.name === 'Eggs') throw { response: { status: 400, data: { error: 'no', code: 'X' } } }
    return { ...p, id: 9 }
  })
  const del = jest.spyOn(client.foodAPI, 'delete').mockResolvedValue({} as any)
  const refused = await addFoods([eggs, oats], { meal: 'lunch', day: '2026-05-02' })
  expect(refused.map((f) => f.name)).toEqual(['Eggs'])
  expect(useFoodNotice.getState().notice).toMatchObject({ count: 1, name: 'Oats', refused: 1 })
  await useFoodNotice.getState().notice!.undo!()
  expect(del.mock.calls).toEqual([[9]])
})

it('the notice goes with the account it was said in', async () => {
  jest.spyOn(client.foodAPI, 'log').mockImplementation(async (p: any) => ({ ...p, id: 1 }))
  await addFoods([oats], { meal: 'lunch', day: '2026-05-02' })
  useAuthStore.setState({ user: { id: 8 } as any })
  expect(useFoodNotice.getState().notice).toBeNull()
})
