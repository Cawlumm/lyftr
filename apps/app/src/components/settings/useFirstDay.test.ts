import { act, renderHook } from '@testing-library/react-native'
import { client, useAuthStore } from '../../lib/lyftr'
import { useFirstDay } from './useFirstDay'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

// Settings opens often and a long history takes several requests: they are made once.
it('reads the first day once however often Settings opens, and again for another account', async () => {
  const read = jest.spyOn(client.workoutAPI, 'summaries').mockResolvedValue([{ day: '2020-03-01' }] as never)
  const open = async () => {
    const hook = await renderHook(() => useFirstDay('2026-01-10T12:00:00Z'))
    await act(async () => {})
    expect(hook.result.current).toBe('2020-03-01')
    await hook.unmount()
  }
  useAuthStore.setState({ user: { id: 1 } as never })
  await open()
  await open()
  expect(read).toHaveBeenCalledTimes(1)
  useAuthStore.setState({ user: { id: 2 } as never })
  await open()
  expect(read).toHaveBeenCalledTimes(2)
})
