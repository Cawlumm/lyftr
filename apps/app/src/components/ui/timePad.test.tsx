// Times typed on our own pad: the digits fill from the right as h mm ss and become seconds once.
import { useEffect, useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { reads, typeOnPad } from '../../testing/pad'
import { NumberLine } from './NumberLine'
import { numberRule, type NumberRule } from './numberLine'
import { PadKeys, usePad } from './Pad'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useIsFocused: () => true }))
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))

const TIME: NumberRule = { step: 5, min: 0, max: 86400, mode: 'clock' }
let held = ''

function Line({ rule = TIME, start = '90' }: { rule?: NumberRule; start?: string }) {
  const [value, setValue] = useState(start)
  useEffect(() => { held = value }, [value])
  const pad = usePad(['time'])
  return (
    <>
      <NumberLine rule={rule} value={value} onChange={setValue} name="time" unit="time" pad={pad} id="time" />
      <PadKeys pad={pad} />
    </>
  )
}

const open = () => fireEvent.press(screen.getByLabelText(/^time, .*Type it$/))
const shown = () => reads(screen.getByTestId('number-typed'))
const key = (name: string) => fireEvent.press(screen.getByRole('button', { name }))
const DEL = 'Delete'

beforeEach(async () => { await i18n.changeLanguage('en') })

it.each([
  ['045', 45, '0:45'],
  ['130', 90, '1:30'],
  ['200', 120, '2:00'],
  ['630', 390, '6:30'],
  ['700', 420, '7:00'],
  ['905', 545, '9:05'],
  ['1730', 1050, '17:30'],
  // An hour on, it is written with the hour.
  ['6000', 3600, '1:00:00'],
  ['10000', 3600, '1:00:00'],
  ['12345', 5025, '1:23:45'],
  // Seconds over 59 carry into the minutes, as the typed field does (duration.ts): never refused.
  ['175', 135, '2:15'],
])('typing %s saves %i seconds and reads %s', async (digits, seconds, reading) => {
  await render(<Line />)
  await open()
  await typeOnPad(null, digits)
  expect(held).toBe(String(seconds))
  expect(shown()).toBe(reading)
})

it('delete takes the last digit typed back', async () => {
  await render(<Line />)
  await open()
  await typeOnPad(null, '905')
  await key(DEL)
  expect(held).toBe('90')
  await typeOnPad(null, '5')
  expect(held).toBe('545')
})

it('delete on a selected number clears it, and the next digit starts fresh', async () => {
  await render(<Line />)
  await open()
  await key(DEL)
  expect(held).toBe('0')
  await typeOnPad(null, '45')
  expect(held).toBe('45')
})

it('plus and minus step from the time typed, and the next digit replaces it', async () => {
  await render(<Line />)
  await open()
  await typeOnPad(null, '905')
  await key('Increase time')
  expect(held).toBe('550')
  await key('Decrease time')
  expect(held).toBe('545')
  await typeOnPad(null, '30')
  expect(held).toBe('30')
})

it('a rest length stops at its hour', async () => {
  await render(<Line rule={numberRule('rest')} />)
  await open()
  await typeOnPad(null, '6000')
  expect(held).toBe('3600')
  await key(DEL)
  expect(held).toBe('360')
  // 1:00:09 is past the hour: the key is not taken.
  await typeOnPad(null, '9')
  expect(held).toBe('360')
})
