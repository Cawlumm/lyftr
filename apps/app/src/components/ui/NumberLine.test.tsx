import { useState } from 'react'
import * as RN from 'react-native'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { HOLD, NumberLine } from './NumberLine'
import { numberRule } from './numberLine'
import { PadKeys, usePad } from './Pad'
import { useUnitAsk } from '../../lib/useUnitKnown'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useIsFocused: () => true }))
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))

const changes = jest.fn()

function Line({ start = '182.4', locked = false }: { start?: string; locked?: boolean }) {
  const [value, setValue] = useState(start)
  const pad = usePad(['weight'])
  return (
    <>
    <NumberLine
      rule={numberRule('bodyweight', { unit: 'lbs' })}
      value={value}
      onChange={(v) => { changes(v); setValue(v) }}
      name="weight"
      unit="lb"
      pad={pad}
      id="weight"
      locked={locked}
    />
    <PadKeys pad={pad} />
    </>
  )
}

const hidden = { includeHiddenElements: true }
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }))

const text = (fontScale: number) => jest.spyOn(RN.Dimensions, 'get').mockReturnValue({ width: 390, height: 844, scale: 1, fontScale })

// The test renderer's own window has text at 200%.
beforeEach(() => {
  changes.mockClear()
  text(1)
})
afterEach(() => jest.restoreAllMocks())

// The founder's rule: the number stands on the middle whatever its length. It does because what
// hangs on its right also stands, unseen, on its left.
it('balances the unit with an unseen twin on the other side', async () => {
  await render(<Line />)
  const ghost = screen.getByTestId('number-ghost', hidden)
  const unit = screen.getByTestId('number-unit', hidden)
  expect(ghost.props.children).toBe('lb')
  expect(unit.props.children).toBe('lb')
  expect(RN.StyleSheet.flatten(ghost.props.style)).toMatchObject({ opacity: 0 })
  // The same type on both, and mirrored padding.
  const look = (e: typeof ghost) => String(e.props.className).replace(/\bp[lr]-1\.5\b/, '').trim()
  expect(look(ghost)).toBe(look(unit))
  expect(ghost.props.className).toContain('pr-1.5')
  expect(unit.props.className).toContain('pl-1.5')
})

it('puts the unit under the number at large text, with no twin', async () => {
  text(2)
  await render(<Line />)
  expect(screen.queryByTestId('number-ghost', hidden)).toBeNull()
  expect(screen.getByTestId('number-unit', hidden)).toBeTruthy()
})

it('shows no number and no unit while the unit is unknown, and asks on a press', async () => {
  useUnitAsk.getState().ask(false)
  await render(<Line locked />)
  expect(screen.queryByText('lb', hidden)).toBeNull()
  expect(screen.queryByLabelText(/182\.4/, hidden)).toBeNull()
  await fireEvent.press(screen.getByTestId('unit-lock'))
  expect(useUnitAsk.getState().asking).toBe(true)
  expect(changes).not.toHaveBeenCalled()
})

it('takes one step a press and runs on while held', async () => {
  jest.useFakeTimers()
  await render(<Line />)
  await press('Increase weight')
  expect(changes).toHaveBeenLastCalledWith('182.6')
  const minus = screen.getByRole('button', { name: 'Decrease weight' })
  await fireEvent(minus, 'longPress')
  await act(() => { jest.advanceTimersByTime(HOLD.every * 3) })
  await fireEvent(minus, 'pressOut')
  expect(changes).toHaveBeenLastCalledWith('181.8')
  await act(() => { jest.advanceTimersByTime(HOLD.every * 5) })
  expect(changes).toHaveBeenCalledTimes(5)
  jest.useRealTimers()
})

it('is typed with our own keys, the first one replacing the number', async () => {
  await render(<Line />)
  await fireEvent.press(screen.getByLabelText('weight, 182.4 lb. Type it'))
  const field = screen.getByLabelText('weight, lb')
  // Not a field: an iPhone brings its own keyboard up for any field with the focus.
  expect(field.type).toBe('View')
  for (const key of ['1', '7', '9', '.', '5']) await press(key)
  expect(changes).toHaveBeenLastCalledWith('179.5')
})

it('gives a screen reader an ordinary field', async () => {
  jest.spyOn(RN.AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true)
  await render(<Line />)
  await act(async () => {})
  await fireEvent(screen.getByLabelText('weight, 182.4 lb. Type it'), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } })
  expect(screen.getByLabelText('weight, lb').type).toBe('TextInput')
  expect(screen.queryByRole('button', { name: '7' })).toBeNull()
})

it('caps typed and pasted decimals in NumberLine TextInput to the rule, with dot and comma', async () => {
  jest.spyOn(RN.AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true)
  const { unmount } = await render(<Line />)
  await act(async () => {})
  await fireEvent(screen.getByLabelText('weight, 182.4 lb. Type it'), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } })
  const weightInput = screen.getByLabelText('weight, lb')
  await fireEvent.changeText(weightInput, '12.34567')
  expect(changes).toHaveBeenLastCalledWith('12.3')
  await fireEvent.changeText(weightInput, '12,34567')
  expect(changes).toHaveBeenLastCalledWith('12.3')
  await unmount()

  const distanceChanges = jest.fn()
  function DistanceLine() {
    const [value, setValue] = useState('5')
    const pad = usePad(['distance'])
    return (
      <NumberLine
        rule={numberRule('distance', { unit: 'kg' })}
        value={value}
        onChange={(v) => { distanceChanges(v); setValue(v) }}
        name="distance"
        unit="km"
        pad={pad}
        id="distance"
      />
    )
  }
  await render(<DistanceLine />)
  await act(async () => {})
  await fireEvent(screen.getByLabelText('distance, 5 km. Type it'), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } })
  const distInput = screen.getByLabelText('distance, km')
  await fireEvent.changeText(distInput, '5.257')
  expect(distanceChanges).toHaveBeenLastCalledWith('5.25')
  await fireEvent.changeText(distInput, '5,257')
  expect(distanceChanges).toHaveBeenLastCalledWith('5.25')
})

// 181.9 in the weigh-in's window had its unit against the frame.
it('keeps the unit clear of a window\'s frame', async () => {
  const frame = { source: 1, width: 188, height: 69, box: { left: 12, top: 9, width: 164, height: 51 }, nudge: { top: 11, width: 72, height: 46 } }
  await render(<NumberLine rule={numberRule('bodyweight', { unit: 'lbs' })} value="181.9" onChange={changes} name="weight" unit="lb" size={40} window={frame} />)
  const box = screen.getByTestId('number-window', hidden)
  await fireEvent(box, 'layout', { nativeEvent: { layout: { width: 164 } } })
  await fireEvent(screen.getByTestId('number-unit', hidden), 'layout', { nativeEvent: { layout: { width: 20 } } })
  // Both sides of the digits: the unit, its unseen twin and the air.
  const digits = RN.StyleSheet.flatten(screen.getByText('9', hidden).props.style).fontSize as number
  expect(2 * 20 + '181.9'.length * 0.62 * digits).toBeLessThanOrEqual(164 - 12)
})

// "g de carbos" and its unseen twin left the number three points of type on a 390 phone.
it('puts a long unit under the number rather than shrink the number to a speck', async () => {
  await render(<NumberLine rule={numberRule('kcal')} value="250" onChange={changes} name="carbs" unit="g de carbos" size={32} />)
  await fireEvent(screen.getByTestId('number-room', hidden), 'layout', { nativeEvent: { layout: { width: 202 } } })
  await fireEvent(screen.getByTestId('number-unit', hidden), 'layout', { nativeEvent: { layout: { width: 92 } } })
  expect(screen.queryByTestId('number-ghost', hidden)).toBeNull()
  expect(RN.StyleSheet.flatten(screen.getByText('2', hidden).props.style).fontSize).toBe(32)
})
