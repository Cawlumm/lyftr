import { useState } from 'react'
import * as RN from 'react-native'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { NumberLine } from './NumberLine'
import { numberRule } from './numberLine'
import { orAway, PadFoot, usePad } from './Pad'

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useIsFocused: () => true }))
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))

const saved = jest.fn()
const closed = jest.fn()

// A sheet's foot with two numbers in it, as the set sheet has.
function Two({ start = ['185', '8'] }: { start?: [string, string] | string[] }) {
  const [weight, setWeight] = useState(start[0])
  const [reps, setReps] = useState(start[1])
  const pad = usePad(['weight', 'reps'])
  return (
    <>
      <NumberLine pad={pad} id="weight" rule={numberRule('weight', { unit: 'lbs', equipment: 'barbell' })} value={weight} onChange={setWeight} name="weight" unit="lb" />
      <NumberLine pad={pad} id="reps" rule={numberRule('reps')} value={reps} onChange={setReps} name="reps" unit="reps" />
      <PadFoot pad={pad} title="Save" onPress={() => saved(weight, reps)} />
      <RN.Pressable accessibilityRole="button" accessibilityLabel="Scrim" onPress={orAway(pad, closed)} />
    </>
  )
}

const open = (name: string) => fireEvent.press(screen.getByLabelText(new RegExp(`^${name}, .*Type it$`)))
const key = (name: string) => screen.getByRole('button', { name })
const press = (name: string) => fireEvent.press(key(name))
const typed = (label: string) => screen.getByLabelText(label).props.accessibilityValue.text

beforeEach(() => {
  saved.mockClear()
  closed.mockClear()
  jest.spyOn(RN.Dimensions, 'get').mockReturnValue({ width: 390, height: 844, scale: 1, fontScale: 1 })
})
afterEach(() => jest.restoreAllMocks())

it('walks from number to number with the sheet\'s own button, which then does its own work', async () => {
  await render(<Two />)
  expect(screen.queryByTestId('number-pad')).toBeNull()
  expect(screen.queryByTestId('pad-away')).toBeNull()
  await open('weight')
  for (const k of ['2', '6', '5']) await press(k)
  expect(typed('weight, lb')).toBe('265')
  await press('Next, reps')
  expect(screen.getByLabelText('reps, reps')).toBeTruthy()
  // One pad: the decimal key left with the weight.
  expect(screen.queryByRole('button', { name: '.' })).toBeNull()
  await press('8')
  await press('Save')
  expect(saved).toHaveBeenCalledWith('265', '8')
  expect(screen.queryByTestId('number-pad')).toBeNull()
})

it('replaces at the first key, adds after it, and starts over once plus or minus changed the number', async () => {
  await render(<Two />)
  await open('weight')
  await press('2')
  await press('2')
  expect(typed('weight, lb')).toBe('22')
  await press('Increase weight')
  expect(typed('weight, lb')).toBe('27')
  await press('9')
  expect(typed('weight, lb')).toBe('9')
})

// A second thumb comes down before the first has lifted: the first key is then never "pressed".
it('loses no digit to two thumbs that overlap', async () => {
  await render(<Two />)
  await open('weight')
  // As a phone sends it: every finger its own touch, but a press only for the first one down.
  await fireEvent(key('2'), 'touchStart')
  await fireEvent(key('6'), 'touchStart')
  await fireEvent.press(key('2'))
  await fireEvent(key('2'), 'touchEnd')
  await fireEvent(key('5'), 'touchStart')
  await fireEvent(key('6'), 'touchEnd')
  await fireEvent(key('5'), 'touchEnd')
  expect(typed('weight, lb')).toBe('265')
})

it('puts the keys away by its own button or a tap beside, keeping what was typed', async () => {
  await render(<Two />)
  await open('weight')
  await press('9')
  await fireEvent.press(screen.getByLabelText('Put the keys away'))
  expect(screen.queryByTestId('number-pad')).toBeNull()
  expect(screen.getByLabelText('weight, 9 lb. Type it')).toBeTruthy()
  await open('weight')
  await press('Scrim')
  expect(screen.queryByTestId('number-pad')).toBeNull()
  expect(closed).not.toHaveBeenCalled()
  await press('Scrim')
  expect(closed).toHaveBeenCalled()
})

it('refuses what is over the number\'s end', async () => {
  await render(<Two />)
  await open('reps')
  for (const k of ['9', '9', '9', '9']) await press(k)
  expect(typed('reps, reps')).toBe('999')
})

it('starts an empty number empty, never at 0, with nothing to step from', async () => {
  await render(<Two start={['', '8']} />)
  expect(screen.queryByText('0', { includeHiddenElements: true })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Increase weight' })).toBeNull()
  await open('weight')
  expect(typed('weight, lb')).toBe('')
})

it('gives a screen reader a real field and no keys of ours, with the same button', async () => {
  jest.spyOn(RN.AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true)
  await render(<Two />)
  await act(async () => {})
  await fireEvent(screen.getByLabelText('weight, 185 lb. Type it'), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } })
  const field = screen.getByLabelText('weight, lb')
  expect(field.type).toBe('TextInput')
  expect(screen.queryByTestId('number-pad')).toBeNull()
  expect(screen.getByRole('button', { name: 'Next, reps' })).toBeTruthy()
})

it('puts the keys away on Android\'s back, before anything else hears it', async () => {
  const os = RN.Platform.OS
  RN.Platform.OS = 'android'
  jest.spyOn(RN.AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false)
  const heard: ((event: never) => unknown)[] = []
  jest.spyOn(RN.BackHandler, 'addEventListener').mockImplementation(((_e: string, f: (event: never) => unknown) => { heard.push(f); return { remove: jest.fn() } }) as never)
  try {
    await render(<Two />)
    await act(async () => {})
    await open('weight')
    expect(screen.getByTestId('number-pad')).toBeTruthy()
    await act(async () => { expect(heard[heard.length - 1](undefined as never)).toBe(true) })
    expect(screen.queryByTestId('number-pad')).toBeNull()
  } finally {
    RN.Platform.OS = os
  }
})

describe('on a computer', () => {
  const os = RN.Platform.OS
  beforeEach(() => {
    RN.Platform.OS = 'web'
    window.matchMedia = jest.fn(() => ({ matches: true })) as never
  })
  afterEach(() => { RN.Platform.OS = os })

  it('types into a field, and Enter is the button', async () => {
    await render(<Two />)
    await open('weight')
    expect(screen.queryByTestId('number-pad')).toBeNull()
    await fireEvent.changeText(screen.getByLabelText('weight, lb'), '200')
    await fireEvent(screen.getByLabelText('weight, lb'), 'submitEditing')
    await fireEvent.changeText(screen.getByLabelText('reps, reps'), '5')
    await fireEvent(screen.getByLabelText('reps, reps'), 'submitEditing')
    expect(saved).toHaveBeenCalledWith('200', '5')
  })
})
