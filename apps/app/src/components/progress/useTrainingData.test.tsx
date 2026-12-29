import { act, renderHook } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import type { Workout } from '@lyftr/shared'
import { client, useAuthStore, useSettingsStore, useTrainingHistory } from '../../lib/lyftr'
import { useTrainingData } from './useTrainingData'

jest.mock('expo-router', () => ({ useFocusEffect: jest.fn() }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

const history = (n: number) => Array.from({ length: n }, (_, i) => ({
  id: n - i, name: 'Push', started_at: new Date(Date.UTC(2024, 0, n - i)).toISOString(), tz_offset_minutes: 0, exercises: [],
})) as unknown as Workout[]

// A server that knows `short`, and one from before it, which answers `limit` whole workouts.
const serve = (all: Workout[], knowsShort: boolean) =>
  jest.spyOn(client.workoutAPI, 'list').mockImplementation(async ({ limit = 20, offset = 0, short } = {}) =>
    all.slice(offset, offset + (knowsShort && short ? short : limit)))

let user = 0
const read = async () => {
  const hook = await renderHook(() => useTrainingData())
  await act(async () => {})
  return hook
}

beforeEach(() => {
  jest.restoreAllMocks()
  jest.spyOn(client.statsAPI, 'bests').mockRejectedValue(new Error('404'))
  useSettingsStore.setState({ fetch: async () => {} })
  // What was read is kept for each account, so every test is another one.
  useAuthStore.setState({ user: { id: ++user, email: 'a@lyftr.local' } as never })
})

it.each([
  // workouts, requests to a server with the short form, requests to one without
  [0, 1, 1], [99, 1, 1], [100, 2, 2], [101, 1, 2], [250, 1, 3], [1000, 1, 10], [1100, 1, 10],
])('reads %i workouts whole from either server', async (n, short, whole) => {
  const all = history(n)
  for (const [knows, requests] of [[true, short], [false, whole]] as const) {
    useAuthStore.setState({ user: { id: ++user, email: 'a@lyftr.local' } as never })
    const list = serve(all, knows)
    const { result, unmount } = await read()
    expect(result.current.workouts).toEqual(all.slice(0, 1000))
    expect(list).toHaveBeenCalledTimes(requests)
    await unmount()
    list.mockRestore()
  }
})

it.each([true, false])('asks only for the newest page on a later visit (short form: %s)', async (knows) => {
  const learn = jest.fn()
  useTrainingHistory.setState({ learn })
  serve(history(250), knows)
  await (await read()).unmount()
  const later = history(251)
  const list = serve(later, knows)
  list.mockClear()
  const { result } = await read()
  expect(result.current.workouts).toEqual(later)
  expect(list).toHaveBeenCalledTimes(1)
  expect(list).toHaveBeenCalledWith({ limit: 100, offset: 0, short: 100 })
  // What the rest of the app learns is the newest page, from either server.
  expect(learn.mock.calls.map(([rows]) => rows.length)).toEqual([100, 100])
  // Pull to refresh reads all of it again.
  await act(() => result.current.onRefresh())
  expect(list).toHaveBeenCalledTimes(knows ? 2 : 4)
  expect(result.current.workouts).toEqual(later)
})
