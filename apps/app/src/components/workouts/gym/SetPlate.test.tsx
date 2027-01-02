import { StyleSheet } from 'react-native'
import { Platform } from 'react-native'
import { act, fireEvent, render, screen, within } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n, TRACKING_TYPES, type TrackingType } from '@lyftr/shared'
import { SetPlate, numberSize, plateFields } from './SetPlate'
import { PadContext } from '../../ui/Pad'
import { createPad } from '../../ui/padState'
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

  it('shows the plan\'s number in an empty field, and a pale 0 for a weight there is none of', async () => {
    const view = await render(plate({ targets: { reps: '8' } }))
    expect(screen.getByLabelText('Weight').props.placeholder).toBe('0')
    expect(screen.getByLabelText('Reps').props.placeholder).toBe('8')
    await view.unmount()
  })

  it('takes a typed comma as the decimal mark', async () => {
    const onType = jest.fn()
    await render(plate({ onType }))
    await fireEvent.changeText(screen.getByLabelText('Weight'), '87,5')
    expect(onType).toHaveBeenCalledWith('weight', 87.5)
  })

  it('caps typed weight to one decimal and distance to two, with dot or comma', async () => {
    const onType = jest.fn()
    const w = await render(plate({ onType }))
    await fireEvent.changeText(screen.getByLabelText('Weight'), '87.55')
    expect(onType).toHaveBeenLastCalledWith('weight', 87.5)
    expect(screen.getByLabelText('Weight').props.value).toBe('87.5')
    await fireEvent.changeText(screen.getByLabelText('Weight'), '87,55')
    expect(onType).toHaveBeenLastCalledWith('weight', 87.5)
    expect(screen.getByLabelText('Weight').props.value).toBe('87.5')
    await w.unmount()

    onType.mockClear()
    await render(plate({ type: 'distance_time', onType }))
    await fireEvent.changeText(screen.getByLabelText('Distance'), '3.145')
    expect(onType).toHaveBeenLastCalledWith('distance', 3140)
    expect(screen.getByLabelText('Distance').props.value).toBe('3.14')
    await fireEvent.changeText(screen.getByLabelText('Distance'), '3,145')
    expect(onType).toHaveBeenLastCalledWith('distance', 3140)
    expect(screen.getByLabelText('Distance').props.value).toBe('3.14')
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

  // The number is one dumbbell's: the plate says so, or two of them are anyone's guess.
  it('says that a dumbbell weight is per dumbbell', async () => {
    await render(plate({ value: { weight: 22.5, reps: 10 }, each: true }))
    expect(screen.getByText('kg per dumbbell')).toBeTruthy()
  })

  it('counts a running hold from the time already on the set, without grips, and buzzes at the target', async () => {
    jest.useFakeTimers()
    const buzz = jest.spyOn(haptic, 'success').mockImplementation(() => {})
    await render(plate({ type: 'time', value: { duration: 30 }, runningSince: Date.now(), targetSeconds: 32 }))
    expect(screen.getByTestId('gym-running-clock').props.children).toBe('0:30')
    expect(screen.queryByLabelText('Increase time')).toBeNull()
    // The goal stays in sight beside the clock.
    expect(screen.getByText('Goal 0:32')).toBeTruthy()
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

// On a phone the number is drawn inside the pocket our own keys type into, which takes its
// padding and border (22 in all) from the 180 between the grips. Sized for the whole 180,
// "176.4" stood as "17…" (simulator run 52102413228).
it.each(['176.4', '102.5', '1000', '82.5', '100'])('draws %s on our own keys no wider than its pocket leaves', async (text) => {
  const pad = createPad({ get: () => undefined } as never)
  await render(<PadContext.Provider value={pad}>{plate({ value: { weight: Number(text), reps: 8 }, unit: 'lbs', padRow: '0:0' })}</PadContext.Provider>)
  const number = within(screen.getByTestId('gym-number-weight')).getByText(text)
  const size = StyleSheet.flatten(number.props.style).fontSize
  // The display face: 0.56 em a digit, 0.28 the mark.
  const ems = [...text].reduce((sum, c) => sum + (c === '.' ? 0.28 : 0.56), 0)
  expect(size * ems).toBeLessThanOrEqual(180 - 22)
  expect(size).toBeLessThanOrEqual(75)
})

it('says added for no weight on top of the body', async () => {
  const view = await render(plate({ added: true, unit: 'lb' }))
  expect(screen.getByText('added lb')).toBeTruthy()
  // A dash read as a number that failed to load.
  expect(screen.getByLabelText('Weight').props.placeholder).toBe('+0')
  await view.rerender(plate({ unit: 'lb' }))
  expect(screen.getByLabelText('Weight').props.placeholder).toBe('0')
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

// Widths of Outfit 700 with tabular figures, in ems, read from the font file.
const ADVANCE: Record<string, number> = { '.': 0.3, ',': 0.283, ':': 0.29, '+': 0.563 }
const width = (text: string) => [...text].reduce((sum, c) => sum + (ADVANCE[c] ?? 0.59), 0)

it.each(['8', '182,5', '182.5', '1002,5', '2204,6', '+22,5', '+102,5', '12,34', '10:00', '1:00:00'])('fits %s in the room between the grips', (text) => {
  // One number on the plate, the upper of two and the lower: the room is the plate less both sides.
  for (const [one, lower, room] of [[true, false, 212], [false, false, 180], [false, true, 180]] as const) {
    expect(numberSize(text, one, lower) * width(text)).toBeLessThanOrEqual(room)
    // Drawn by our keys, its pocket takes 11 on each side.
    expect(numberSize(text, one, lower, 22) * width(text)).toBeLessThanOrEqual(room - 22)
  }
})
