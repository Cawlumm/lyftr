import { act, renderHook, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import type { Workout } from '@lyftr/shared'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
let mockFocus: () => void | (() => void) = () => {}
jest.mock('expo-router', () => ({ useFocusEffect: (run: typeof mockFocus) => { mockFocus = run } }))

const { client } = require('../../lib/lyftr') as typeof import('../../lib/lyftr')
const { noteHistoryChange } = require('../../lib/historyChanges') as typeof import('../../lib/historyChanges')
const { useOlderDays } = require('./useStack') as typeof import('./useStack')

const listed = (...ids: number[]) => ids.map((id) => ({ id, started_at: `2026-03-0${id}T12:00:00Z`, tz_offset_minutes: 0 }) as Workout)
const days = (...on: string[]) => on.map((day) => ({ day })) as never
const summaries = jest.spyOn(client.workoutAPI, 'summaries')
const open = async () => {
  summaries.mockReset().mockResolvedValueOnce(days('2026-03-02', '2025-01-01'))
  const view = await renderHook(({ workouts }: { workouts: Workout[] }) => useOlderDays(workouts, true, 1), { initialProps: { workouts: listed(1, 2) } })
  await waitFor(() => expect(view.result.current).toEqual(['2026-03-02', '2025-01-01']))
  return view
}

it('visits that find nothing new read nothing', async () => {
  const view = await open()
  await view.rerender({ workouts: listed(1, 2) })
  await view.rerender({ workouts: listed(1, 2) })
  expect(summaries).toHaveBeenCalledTimes(1)
})

it('an old workout changed on another page: one read, when the page is back and has loaded', async () => {
  const view = await open()
  let leave: void | (() => void)
  await act(async () => { leave = mockFocus(); leave?.() })
  await act(async () => { noteHistoryChange(); noteHistoryChange() })
  expect(summaries).toHaveBeenCalledTimes(1)
  summaries.mockResolvedValueOnce(days('2026-03-02'))
  await act(async () => { mockFocus() })
  await view.rerender({ workouts: listed(1, 2) })
  await waitFor(() => expect(view.result.current).toEqual(['2026-03-02']))
  await view.rerender({ workouts: listed(1, 2) })
  expect(summaries).toHaveBeenCalledTimes(2)
})

it('without an answer keeps what it knew, and asks again on the next visit', async () => {
  const view = await open()
  summaries.mockRejectedValueOnce(new Error('offline'))
  await act(async () => { noteHistoryChange() })
  expect(summaries).toHaveBeenCalledTimes(2)
  expect(view.result.current).toEqual(['2026-03-02', '2025-01-01'])
  summaries.mockResolvedValueOnce(days('2026-03-02'))
  await view.rerender({ workouts: listed(1, 2) })
  await waitFor(() => expect(view.result.current).toEqual(['2026-03-02']))
})

it('the list itself changed, as when another device wrote: reads', async () => {
  const view = await open()
  summaries.mockResolvedValueOnce(days('2026-03-03'))
  await view.rerender({ workouts: listed(1, 3) })
  await waitFor(() => expect(view.result.current).toEqual(['2026-03-03']))
})
