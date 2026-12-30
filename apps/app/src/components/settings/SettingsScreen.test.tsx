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
import { router } from 'expo-router'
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
    expect(screen.getByText('Daily targets')).toBeTruthy()

    await flip('Show food', false)

    expect(put.mock.calls).toEqual([[{ food_hidden: true }]])
    expect(screen.queryByText('Daily targets')).toBeNull()
    expect(screen.getByText('Hidden everywhere. Nothing is deleted.')).toBeTruthy()
    expect(tabs.result.current).toEqual(['home', 'train', 'progress'])
  })

  const handed = { calorie_target: 2000, protein_target: 150, carb_target: 250, fat_target: 65, targets_chosen: undefined as boolean | undefined }
  it.each([
    ['server', 'numbers nobody chose', { ...handed, targets_chosen: false }, 'Not set'],
    ['server', 'the same numbers, saved', { ...handed, targets_chosen: true }, '2,000 kcal'],
    ['server', 'an older server that does not say', handed, '2,000 kcal'],
    ['server', 'a 0', { ...handed, calorie_target: 0 }, 'Not set'],
    ['phone', 'a 0', { ...handed, calorie_target: 0 }, 'Not set'],
    ['phone', 'typed numbers', handed, '2,000 kcal'],
  ] as const)('targets on a %s with %s read right', async (place, _what, targets, shown) => {
    useAuthStore.setState({ place })
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, ...targets, display_name: 'Sam' } }))
    await render(<SettingsScreen />)
    expect(screen.getByText(shown)).toBeTruthy()
    useAuthStore.setState({ place: 'server' })
  })

  it('a refusal puts it back and says so', async () => {
    put.mockRejectedValue({ isAxiosError: true, response: { status: 400, data: {} } })
    await render(<SettingsScreen />)

    await flip('Show food', false)

    expect(screen.getByText('That was not saved')).toBeTruthy()
    expect(screen.getByRole('switch', { name: 'Show food' }).props.value).toBe(true)
    expect(screen.getByText('Daily targets')).toBeTruthy()
  })
})

describe('Settings: tracking weight', () => {
  it('turning it off sends that field alone and says nothing is deleted', async () => {
    await render(<SettingsScreen />)
    expect(screen.getByRole('switch', { name: 'Show weight' }).props.value).toBe(true)

    await flip('Show weight', false)

    expect(put.mock.calls).toEqual([[{ weight_hidden: true }]])
    expect(screen.getByText('Hidden everywhere. Nothing is deleted.')).toBeTruthy()
    expect(screen.getByText('Daily targets')).toBeTruthy()
  })

  it('a refusal puts it back and says so', async () => {
    put.mockRejectedValue({ isAxiosError: true, response: { status: 400, data: {} } })
    await render(<SettingsScreen />)

    await flip('Show weight', false)

    expect(screen.getByText('That was not saved')).toBeTruthy()
    expect(screen.getByRole('switch', { name: 'Show weight' }).props.value).toBe(true)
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

  it('System is a choice of its own', async () => {
    await render(<SettingsScreen />)
    await act(async () => { await fireEvent.press(screen.getByRole('radio', { name: 'System' })) })
    expect(useThemeStore.getState().choice).toBe('system')
  })
})

describe('Settings: what stands where', () => {
  it('groups in order, without the workout layout, which the workout itself switches', async () => {
    await render(<SettingsScreen />)
    const titles = ['Account', 'Training', 'Food', 'Weight', 'Appearance', 'About']
    const shown = screen.getAllByText(new RegExp(`^(${titles.join('|')})$`)).map((n) => [n.props.children].flat().join(''))
    expect(shown).toEqual(titles)
    expect(screen.queryByText('Workout shows')).toBeNull()
    expect(screen.getByRole('switch', { name: 'Reduce motion' })).toBeTruthy()
    // The page is in the phone's words, which the web has none of.
    expect(screen.queryByText('How your plan works')).toBeNull()
  })

  it('has the way to How your plan works on a phone, under About', async () => {
    useAuthStore.setState({ place: 'phone' })
    await render(<SettingsScreen />)
    await fireEvent.press(screen.getByRole('button', { name: 'How your plan works' }))
    expect(router.push).toHaveBeenCalledWith('/how-it-works')
    useAuthStore.setState({ place: 'server' })
  })
})

describe('Plates and bar', () => {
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

it('dates someone from their first workout where that is before their account', async () => {
  useAuthStore.setState({ place: 'server', user: { id: 7, email: 'a@b.c', created_at: '2026-12-20T12:00:00Z' } as never })
  const summaries = jest.spyOn(client.workoutAPI, 'summaries').mockResolvedValue([{ id: 2, day: '2026-11-30' }, { id: 1, day: '2026-11-17' }] as never)
  await render(<SettingsScreen />)
  await act(async () => {})
  expect(screen.getByText('With Lyftr since November 2026')).toBeTruthy()
  summaries.mockRestore()
})
