jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

import { useAuthStore, useSettingsStore } from './lyftr'

const user = (id: number) => ({ id, email: `u${id}@local.test` }) as never

describe('settings follow the signed-in account', () => {
  beforeEach(() => {
    useAuthStore.setState({ isAuthenticated: true, user: user(1) })
    useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, weight_unit: 'kg', display_name: 'First' }, loaded: true, loadFailed: false }))
  })

  it('forgets the account on sign-out', () => {
    useAuthStore.setState({ isAuthenticated: false, user: null })
    const s = useSettingsStore.getState()
    expect(s.loaded).toBe(false)
    expect(s.settings.weight_unit).toBe('lbs')
    expect(s.settings.display_name ?? '').toBe('')
  })

  it('forgets the account when another one signs in', () => {
    useAuthStore.setState({ user: user(2) })
    expect(useSettingsStore.getState().loaded).toBe(false)
  })

  it('keeps settings when the same account refreshes', () => {
    useAuthStore.setState({ user: user(1) })
    expect(useSettingsStore.getState().settings.weight_unit).toBe('kg')
  })
})
