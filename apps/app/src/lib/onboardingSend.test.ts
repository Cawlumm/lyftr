jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

import { act, renderHook } from '@testing-library/react-native'
import { client, flushOutbox, useAuthStore, useLogOutbox, useServerStore, useSettingsStore, useWorkoutOutbox } from './lyftr'
import { useOutboxTriggers } from './useOutboxTriggers'

jest.mock('./outboxTriggers', () => ({ isForeground: () => true, onForeground: () => () => {} }))

// Waiting onboarding answers go out on the outboxes' triggers (useOutboxTriggers).

beforeEach(() => {
  jest.useFakeTimers()
  useSettingsStore.getState().reset()
  useServerStore.setState({ isHydrated: true, serverUrl: '' })
  useAuthStore.setState({ user: { id: 1, email: 'a@b.c' }, isAuthenticated: true, isHydrated: true } as never)
  useWorkoutOutbox.setState({ isHydrated: true })
  useLogOutbox.setState({ isHydrated: true })
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms) })

it('sends them as soon as they are kept, again after a backoff while the server is down, and then stops', async () => {
  const put = jest.spyOn(client.userAPI, 'updateSettings').mockRejectedValue(new Error('down'))
  await renderHook(() => useOutboxTriggers())
  await act(async () => { await useSettingsStore.getState().finishOnboarding({ weight_unit: 'kg' }) })
  await advance(10)
  expect(put).toHaveBeenCalledTimes(1)
  expect(put).toHaveBeenLastCalledWith({ weight_unit: 'kg', onboarding_done: true })
  expect(await flushOutbox()).toMatchObject({ stopped: 'retry' })
  await advance(0)
  put.mockReset()
  put.mockResolvedValue({ weight_unit: 'kg', onboarded_at: 'now' } as never)
  await advance(5 * 60_000)
  expect(put).toHaveBeenCalledTimes(1)
  expect(useSettingsStore.getState().onboardingPending).toBe(false)
  await advance(30 * 60_000)
  expect(put).toHaveBeenCalledTimes(1)
})
