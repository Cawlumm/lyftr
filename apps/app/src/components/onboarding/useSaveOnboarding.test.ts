import { act, renderHook } from '@testing-library/react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

import type { UserSettings } from '@lyftr/shared'
import { client, useSettingsStore } from '../../lib/lyftr'
import { useSaveOnboarding } from './useSaveOnboarding'

// A server whose answers are let go one by one, in any order. Each is the whole settings row as it
// was when that request reached it, which is what makes a late one dangerous.
let row: Record<string, unknown>
let answer: (() => Promise<void>)[]
let put: jest.SpyInstance
beforeEach(() => {
  row = { onboarded_at: null, weight_unit: 'lbs' }
  answer = []
  put = jest.spyOn(client.userAPI, 'updateSettings').mockImplementation((patch) => {
    const { onboarding_done, ...fields } = patch as Record<string, unknown>
    row = { ...row, ...fields, ...(onboarding_done ? { onboarded_at: 'now' } : {}) }
    const reply = { ...row } as unknown as UserSettings
    return new Promise((resolve) => answer.push(() => act(async () => resolve(reply))))
  })
  useSettingsStore.setState((s) => ({ loaded: true, settings: { ...s.settings, onboarded_at: null } }) as never)
})
afterEach(() => put.mockRestore())
const onboardedAt = () => useSettingsStore.getState().settings.onboarded_at

describe('useSaveOnboarding', () => {
  it('never has two saves out at once, whatever is tapped, so none can undo another', async () => {
    const { result } = await renderHook(() => useSaveOnboarding())
    let done: boolean | undefined
    await act(async () => {
      result.current.save({ goal: 'build_muscle' })
      result.current.save({ days_per_week: 3 })
      result.current.save({ weight_unit: 'kg' })
      void result.current.finish({ goal: 'build_muscle' }).then((ok) => { done = ok })
    })
    expect(put).toHaveBeenCalledTimes(1)
    await answer[0]()
    expect(put).toHaveBeenCalledTimes(2)
    expect(put).toHaveBeenLastCalledWith({ goal: 'build_muscle', days_per_week: 3, weight_unit: 'kg', onboarding_done: true })
    await answer[1]()
    expect(done).toBe(true)
    expect(put).toHaveBeenCalledTimes(2)
    expect(onboardedAt()).toBe('now')
  })

  it('redraws nothing for a save behind the screen, sent or answered', async () => {
    let drawn = 0
    const { result } = await renderHook(() => {
      drawn++
      return useSaveOnboarding()
    })
    const before = drawn
    await act(async () => { result.current.save({ goal: 'build_muscle' }) })
    await answer[0]()
    expect(put).toHaveBeenCalledTimes(1)
    expect(drawn).toBe(before)
  })

  it('a failed save is told until the next try', async () => {
    const { result } = await renderHook(() => useSaveOnboarding())
    put.mockRejectedValueOnce(new Error('down'))
    await act(async () => { result.current.save({ weight_unit: 'kg' }) })
    expect(result.current.error).toBeTruthy()
    await act(async () => { result.current.retry() })
    expect(result.current.error).toBeNull()
    await answer[0]()
    expect(result.current.error).toBeNull()
  })

  it('is busy from the moment it is asked to finish, also while an earlier save is still out', async () => {
    const { result } = await renderHook(() => useSaveOnboarding())
    await act(async () => { result.current.save({ weight_unit: 'kg' }) })
    expect(result.current.busy).toBe(false)
    await act(async () => { void result.current.finish({}) })
    expect(put).toHaveBeenCalledTimes(1)
    expect(result.current.busy).toBe(true)
    await answer[0]()
    expect(result.current.busy).toBe(true)
    await answer[1]()
    expect(result.current.busy).toBe(false)
  })

  it('something changed while finishing is saved after it, and leaves onboarding finished', async () => {
    const { result } = await renderHook(() => useSaveOnboarding())
    await act(async () => { void result.current.finish({}) })
    await act(async () => { result.current.save({ weight_unit: 'kg' }) })
    expect(put).toHaveBeenCalledTimes(1)
    await answer[0]()
    expect(put).toHaveBeenLastCalledWith({ weight_unit: 'kg' })
    await answer[1]()
    expect(useSettingsStore.getState().settings).toMatchObject({ onboarded_at: 'now', weight_unit: 'kg' })
  })

  it('a finish that fails keeps what was unsaved for the next try', async () => {
    const { result } = await renderHook(() => useSaveOnboarding())
    put.mockRejectedValueOnce(new Error('down')).mockRejectedValueOnce(new Error('down'))
    await act(async () => { result.current.save({ weight_unit: 'kg' }) })
    expect(result.current.error).toBeTruthy()
    await act(async () => { expect(await result.current.finish({})).toBe(false) })
    expect(result.current.finishError).toBeTruthy()
    await act(async () => { void result.current.finish({}) })
    expect(put).toHaveBeenLastCalledWith({ weight_unit: 'kg', onboarding_done: true })
    await answer[0]()
    expect(result.current.error).toBeNull()
  })
})
