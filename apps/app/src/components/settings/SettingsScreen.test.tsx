import { act, fireEvent, render, screen } from '@testing-library/react-native'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
}))
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: View }
})

import { renderHook } from '@testing-library/react-native'
import { client, useAuthStore, useSettingsStore, useThemeStore } from '../../lib/lyftr'
import { useNavTabs } from '../../lib/navTabs'
import SettingsScreen from '../../../app/(tabs)/settings/index'
import { PlatesScreen } from './PlatesScreen'

const put = jest.spyOn(client.userAPI, 'updateSettings')
const base = useSettingsStore.getState().settings

beforeEach(() => {
  put.mockReset().mockImplementation(async (patch) => ({ ...base, ...patch }))
  useSettingsStore.getState().reset()
  useSettingsStore.setState({ settings: { ...base, weight_unit: 'lbs', food_hidden: false, rest_enabled: true, rest_seconds_default: 90 }, loaded: true, loadFailed: false, assumedUnit: null, fetch: jest.fn().mockResolvedValue(undefined) })
})

const flip = (name: string, on: boolean) => act(async () => { await fireEvent(screen.getByRole('switch', { name }), 'valueChange', on) })

describe('Settings: tracking food', () => {
  it('turning it off sends that field alone, hides the targets and takes the tab away', async () => {
    const tabs = await renderHook(() => useNavTabs().map((t) => t.key))
    await render(<SettingsScreen />)
    expect(screen.getByText('Targets for a day')).toBeTruthy()

    await flip('Track food', false)

    expect(put.mock.calls).toEqual([[{ food_hidden: true }]])
    expect(screen.queryByText('Targets for a day')).toBeNull()
    expect(screen.getByText('Hidden everywhere. Nothing is deleted.')).toBeTruthy()
    expect(tabs.result.current).toEqual(['home', 'train', 'progress'])
  })

  it.each([['server', '0 kcal'], ['phone', 'Not set']] as const)('a 0 target on a %s reads "%s"', async (place, shown) => {
    useAuthStore.setState({ place })
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, calorie_target: 0, display_name: 'Sam' } }))
    await render(<SettingsScreen />)
    expect(screen.getByText(shown)).toBeTruthy()
    useAuthStore.setState({ place: 'server' })
  })

  it('a refusal puts it back and says so', async () => {
    put.mockRejectedValue({ isAxiosError: true, response: { status: 400, data: {} } })
    await render(<SettingsScreen />)

    await flip('Track food', false)

    expect(screen.getByText('That was not saved')).toBeTruthy()
    expect(screen.getByRole('switch', { name: 'Track food' }).props.value).toBe(true)
    expect(screen.getByText('Targets for a day')).toBeTruthy()
  })
})

describe('Settings: one tap each', () => {
  it('the unit changes at once and Undo changes it back', async () => {
    await render(<SettingsScreen />)
    await act(async () => { await fireEvent.press(screen.getByRole('button', { name: 'kg' })) })
    expect(useSettingsStore.getState().settings.weight_unit).toBe('kg')
    await act(async () => { await fireEvent.press(screen.getByRole('button', { name: 'Undo' })) })
    expect(put.mock.calls).toEqual([[{ weight_unit: 'kg' }], [{ weight_unit: 'lbs' }]])
  })

  it('a usual rest is one tap, and the lengths go with the timer off', async () => {
    await render(<SettingsScreen />)
    await fireEvent.press(screen.getByRole('button', { name: '3:00' }))
    expect(useSettingsStore.getState().settings.rest_seconds_default).toBe(180)
    await flip('Rest timer', false)
    expect(screen.queryByRole('button', { name: '3:00' })).toBeNull()
  })

  it('As the phone is a choice of its own', async () => {
    await render(<SettingsScreen />)
    await act(async () => { await fireEvent.press(screen.getByRole('radio', { name: 'As the phone' })) })
    expect(useThemeStore.getState().choice).toBe('system')
  })
})

describe('Plates I own', () => {
  it('unticking a plate saves this unit\'s set alone', async () => {
    await render(<PlatesScreen />)
    await act(async () => { await fireEvent.press(screen.getByRole('checkbox', { name: '2.5 lb' })) })
    expect(put.mock.calls).toEqual([[{ plates_lbs: { bar: 45, sizes: [45, 35, 25, 10, 5] } }]])
    expect(screen.getByRole('checkbox', { name: '2.5 lb' }).props.accessibilityState.checked).toBe(false)
  })

  it('a refused change is undone and said', async () => {
    put.mockRejectedValue({ isAxiosError: true, response: { status: 400, data: {} } })
    await render(<PlatesScreen />)
    await act(async () => { await fireEvent.press(screen.getByRole('checkbox', { name: '45 lb' })) })
    expect(screen.getByRole('checkbox', { name: '45 lb' }).props.accessibilityState.checked).toBe(true)
    expect(screen.getByText('That was not saved')).toBeTruthy()
  })

  it('offers nothing to tick while the plates on screen are only defaults', async () => {
    useSettingsStore.setState({ loaded: true, loadFailed: true })
    await render(<PlatesScreen />)
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    expect(screen.getByText("Couldn't load your plates")).toBeTruthy()
  })
})
