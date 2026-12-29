import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { act, renderHook } from '@testing-library/react-native'
import { useAuthStore } from './lyftr'
import { usePickedDay } from './pickedDay'
import { storage } from './storage'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

const as = (id: number) => useAuthStore.setState({ user: { id, email: 'a@b.c' } } as never)
const TODAY = '2026-12-23'
const picked = async (trained: string[], today = TODAY) => (await renderHook(() => usePickedDay(trained, today))).result.current.picked

it('holds the day until it has passed or they trained, for that account alone, and outlives a restart', async () => {
  as(1)
  const { result } = await renderHook(() => usePickedDay(['2026-12-21'], TODAY))
  await act(async () => { result.current.pick('2026-12-25') })
  expect(await picked(['2026-12-21'])).toBe('2026-12-25')
  expect(await picked(['2026-12-21'], '2026-12-25')).toBe('2026-12-25')
  expect(await picked(['2026-12-21'], '2026-12-26')).toBe('')
  expect(await picked(['2026-12-21', TODAY])).toBe('')
  as(2)
  expect(await picked(['2026-12-21'])).toBe('')
  expect(JSON.parse((await storage.get('lyftr_picked_day'))!)).toMatchObject({ day: '2026-12-25', after: '2026-12-21' })
})
