import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { renderHook, act } from '@testing-library/react-native'
import { useAuthStore, useWorkoutSession } from '../../lib/lyftr'
import { useSignOut } from './useSignOut'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

describe('useSignOut', () => {
  const logout = jest.fn(async () => {})

  beforeEach(() => {
    logout.mockClear()
    useAuthStore.setState({ logout })
    useWorkoutSession.getState().cancelSession()
  })

  it('signs out at once with nothing in progress', async () => {
    const { result } = await renderHook(() => useSignOut())
    await act(async () => result.current.request())
    expect(logout).toHaveBeenCalledTimes(1)
    expect(result.current.sheet.props.open).toBe(false)
  })

  it('asks before signing out with a workout in progress', async () => {
    useWorkoutSession.setState({ session: { name: 'Push', started_at: '2026-12-10T10:00:00.000Z', exercises: [] } })
    const { result } = await renderHook(() => useSignOut())
    await act(async () => result.current.request())
    expect(logout).not.toHaveBeenCalled()
    expect(result.current.sheet.props.open).toBe(true)
    expect(result.current.sheet.props.message).toContain('stays on this phone')
    await act(async () => result.current.sheet.props.onConfirm())
    expect(logout).toHaveBeenCalledTimes(1)
  })

  it('says so when signing out fails, with the retry under the finger', async () => {
    logout.mockRejectedValueOnce(new Error('full'))
    const { result } = await renderHook(() => useSignOut())
    await act(async () => result.current.request())
    expect(result.current.sheet.props.open).toBe(true)
    expect(result.current.sheet.props.error).toBe("Couldn't sign out. Try again.")
    await act(async () => result.current.sheet.props.onConfirm())
    expect(logout).toHaveBeenCalledTimes(2)
    expect(result.current.sheet.props.open).toBe(false)
  })
})
