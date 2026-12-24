import { StyleSheet } from 'react-native'
import { Platform } from 'react-native'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n, TRACKING_TYPES, type TrackingType } from '@lyftr/shared'
import { SetPlate, plateFields } from './SetPlate'
import type { SetField } from '../SetFields'
import { useSettingsStore } from '../../../lib/lyftr'
import { useUnitAsk } from '../../../lib/useUnitKnown'
import { haptic } from '../../../lib/haptics'

let mockScreen = { width: 390, height: 844, scale: 3, fontScale: 1 }
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockScreen }))
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

const LABELS: Record<SetField, string> = { weight: 'Weight', reps: 'Reps', distance: 'Distance', duration: 'Time' }
const EXPECTED: Record<TrackingType, SetField[]> = {
  weight_reps: ['weight', 'reps'],
  reps: ['reps'],
  time: ['duration'],
  distance_time: ['distance', 'duration'],
  time_weight: ['weight', 'duration'],
}

const plate = (props: Partial<React.ComponentProps<typeof SetPlate>> = {}) => (
  <SetPlate type="weight_reps" colour="bright" unit="kg" value={{}} targets={{}} onType={jest.fn()} onStep={jest.fn()} resetKey="0:0" landing={null} {...props} />
)

beforeEach(async () => {
  await i18n.changeLanguage('en')
  useSettingsStore.setState({ loaded: true, loadFailed: false })
})
afterEach(() => jest.useRealTimers())

describe('SetPlate', () => {
  it('draws the numbers of the exercise\'s type, weight or distance on top', async () => {
    for (const type of TRACKING_TYPES) {
      expect(plateFields(type)).toEqual(EXPECTED[type])
      const view = await render(plate({ type }))
      const shown = (Object.keys(LABELS) as SetField[]).filter((f) => screen.queryByLabelText(LABELS[f]))
      expect(shown.sort()).toEqual([...EXPECTED[type]].sort())
      await view.unmount()
    }
  })

  // On an iPhone 260 typed into 255 became 260255.
  it('selects the number on focus, so typing replaces it', async () => {
    await render(plate())
    expect(screen.getByLabelText('Weight').props.selectTextOnFocus).toBe(true)
    expect(screen.getByLabelText('Reps').props.selectTextOnFocus).toBe(true)
  })

  // Android's selection came back after the first key and ate it (#151).
  it('on Android replaces the number without a selection, once, and a deletion edits it', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'android')
    const onType = jest.fn()
    await render(plate({ value: { weight: 255, reps: 6 }, unit: 'lbs', onType }))
    const weight = screen.getByLabelText('Weight')
    expect(weight.props.selectTextOnFocus).toBe(false)
    await fireEvent(weight, 'focus')
    await fireEvent.changeText(weight, '2255')
    expect(onType).toHaveBeenLastCalledWith('weight', 2)
    await fireEvent.changeText(screen.getByLabelText('Weight'), '26')
    await fireEvent.changeText(screen.getByLabelText('Weight'), '260')
    expect(onType).toHaveBeenLastCalledWith('weight', 260)
    const reps = screen.getByLabelText('Reps')
    await fireEvent(reps, 'focus')
    await fireEvent.changeText(reps, '')
    await fireEvent.changeText(screen.getByLabelText('Reps'), '7')
    expect(onType).toHaveBeenLastCalledWith('reps', 7)
    os.restore()
  })

  it('refuses a weight past what a set can hold', async () => {
    const onType = jest.fn()
    await render(plate({ value: { weight: 255 }, unit: 'lbs', onType }))
    await fireEvent.changeText(screen.getByLabelText('Weight'), '260255')
    expect(onType).not.toHaveBeenCalled()
  })

  it('shows the plan\'s number in an empty field, and asks for a weight there is none of', async () => {
    const view = await render(plate({ targets: { reps: '8' } }))
    expect(screen.getByLabelText('Weight').props.placeholder).toBe('Add')
    expect(screen.getByLabelText('Reps').props.placeholder).toBe('8')
    await view.unmount()
  })

  it('takes a typed comma as the decimal mark', async () => {
    const onType = jest.fn()
    await render(plate({ onType }))
    await fireEvent.changeText(screen.getByLabelText('Weight'), '87,5')
    expect(onType).toHaveBeenCalledWith('weight', 87.5)
  })

  it('a press on a grip is one step; holding runs, faster after a dozen, until let go', async () => {
    jest.useFakeTimers()
    const onStep = jest.fn()
    await render(plate({ onStep }))
    const up = screen.getByLabelText('Increase weight')
    await fireEvent.press(up)
    expect(onStep.mock.calls).toEqual([['weight', 1]])
    onStep.mockClear()
    await fireEvent(up, 'longPress')
    await act(async () => { jest.advanceTimersByTime(110 * 14) })
    expect(onStep.mock.calls.length).toBe(15)
    expect(onStep.mock.calls[12]).toEqual(['weight', 1])
    expect(onStep.mock.calls[14]).toEqual(['weight', 2])
    await fireEvent(up, 'pressOut')
    await act(async () => { jest.advanceTimersByTime(1000) })
    expect(onStep.mock.calls.length).toBe(15)
  })

  it('counts a running hold from the time already on the set, without grips, and buzzes at the target', async () => {
    jest.useFakeTimers()
    const buzz = jest.spyOn(haptic, 'success').mockImplementation(() => {})
    await render(plate({ type: 'time', value: { duration: 30 }, runningSince: Date.now(), targetSeconds: 32 }))
    expect(screen.getByTestId('gym-running-clock').props.children).toBe('0:30')
    expect(screen.queryByLabelText('Increase time')).toBeNull()
    expect(buzz).not.toHaveBeenCalled()
    await act(async () => { jest.advanceTimersByTime(3000) })
    expect(screen.getByTestId('gym-running-clock').props.children).toBe('0:33')
    expect(buzz).toHaveBeenCalledTimes(1)
    buzz.mockRestore()
  })

  it('asks for the unit instead of taking a weight in a guessed one', async () => {
    useSettingsStore.setState({ loaded: false, loadFailed: true })
    useUnitAsk.getState().ask(false)
    await render(plate({ unit: '' }))
    await fireEvent.press(screen.getByTestId('unit-lock'))
    expect(useUnitAsk.getState().asking).toBe(true)
  })
})

it('draws a longer number smaller, so it is not cut', async () => {
  const size = () => StyleSheet.flatten(screen.getByLabelText('Weight').props.style).fontSize
  const view = await render(plate({ value: { weight: 26025, reps: 6 }, unit: 'lbs' }))
  const five = size()
  await view.rerender(plate({ value: { weight: 260255, reps: 6 }, unit: 'lbs' }))
  expect(size()).toBeLessThan(five)
})

it('shows a dash and says added for no weight on top of the body, not a word to fill in', async () => {
  const view = await render(plate({ added: true, unit: 'lb' }))
  expect(screen.getByText('added lb')).toBeTruthy()
  expect(screen.getByLabelText('Weight').props.placeholder).toBe('–')
  await view.rerender(plate({ unit: 'lb' }))
  expect(screen.getByLabelText('Weight').props.placeholder).toBe('Add')
})

it('draws the word that asks for a weight small enough to be whole, and the English one as before', async () => {
  const size = () => StyleSheet.flatten(screen.getByLabelText(i18n.t('gym.labels.weight')).props.style).fontSize as number
  const view = await render(plate({ unit: 'lb' }))
  expect(size()).toBe(75)
  await view.unmount()
  await i18n.changeLanguage('es')
  await render(plate({ unit: 'lb' }))
  // 158 of the plate's 360 are the word's; a letter of this face takes up to 0.62 of its size.
  expect(size() * 0.62 * i18n.t('gym.plate.add').length).toBeLessThanOrEqual(158)
})

it('leaves room for a descender between the unit and the typed number, at both text sizes', async () => {
  for (const fontScale of [1, 1.3]) {
    mockScreen = { ...mockScreen, fontScale }
    const view = await render(plate({ unit: 'kg' }))
    const top = StyleSheet.flatten(screen.getByText('kg').props.style).top as number
    await view.unmount()
    // Within the upper row (at 56 of the 360) the pocket begins at 79; the unit's line is 16 by 1.26.
    expect(79 - 56 - (top + 16 * 1.26 * fontScale)).toBeGreaterThanOrEqual(6)
  }
  mockScreen = { ...mockScreen, fontScale: 1 }
})
