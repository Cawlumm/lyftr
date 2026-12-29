import { readFileSync } from 'fs'
import { join } from 'path'
import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { ChevronLeft } from './icons'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() },
}))
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
}))

import { Button, Field, IconButton, MonthBars, PasswordField, ProportionBar } from '.'
import { AuthField } from '../authui'

// The screen-reader names and roles C11/C12 introduced. Pinned explicitly (not a snapshot) so
// dropping one fails with the name of the thing that went missing. The language is en
// (the test default), so these are the English strings.
describe('accessibility labels and roles (en)', () => {
  it('IconButton is a button named by its label', async () => {
    await render(<IconButton icon={ChevronLeft} label="Go back" onPress={jest.fn()} />)
    expect(screen.getByRole('button', { name: 'Go back' })).toBeTruthy()
    expect(screen.getByLabelText('Go back')).toBeTruthy()
  })

  it('every back button on the form screens is labelled with common.goBack', () => {
    const files = [
      'src/components/workouts/LogPast.tsx',
      'app/(tabs)/workouts/start.tsx',
      'src/components/program/NewProgram.tsx',
      'src/components/food/AddFood.tsx',
    ]
    for (const f of files) {
      expect(readFileSync(join(__dirname, '../../..', f), 'utf8')).toMatch(/((accessibilityLabel|label)=\{|label: )t\('common\.goBack'\)/)
    }
  })

  it('Field names its TextInput from the visible label', async () => {
    await render(<Field label="Email" value="" onChangeText={jest.fn()} />)
    expect(screen.getByLabelText('Email').props.accessibilityLabel).toBe('Email')
  })

  it('Field without a label does not invent one', async () => {
    await render(<Field placeholder="Search" value="" onChangeText={jest.fn()} />)
    expect(screen.getByPlaceholderText('Search').props.accessibilityLabel).toBeUndefined()
  })

  it('AuthField names its TextInput from the label, not the upper-cased copy', async () => {
    await render(<AuthField label="Email" value="" onChangeText={jest.fn()} />)
    expect(screen.getByLabelText('Email')).toBeTruthy()
  })

  it('AuthField fills its box, so iOS cannot clip the characters and the whole box takes the tap', async () => {
    await render(<AuthField label="Confirm password" password value="" onChangeText={jest.fn()} />)
    expect(StyleSheet.flatten(screen.getByLabelText('Confirm password').props.style).height).toBeGreaterThanOrEqual(44)
  })

  it('PasswordField labels the input and a show/hide toggle button', async () => {
    await render(<PasswordField label="Password" textContentType="password" value="" onChangeText={jest.fn()} />)
    expect(screen.getByLabelText('Password')).toBeTruthy()
    expect(screen.getByRole('button', { name: /show password/i })).toBeTruthy()
  })

  it('PasswordField pads its toggle to a 44x44 box, not a native-only hitSlop', async () => {
    await render(<PasswordField label="Password" textContentType="password" value="" onChangeText={jest.fn()} />)
    const toggle = screen.getByRole('button', { name: /show password/i })
    expect(toggle.props.hitSlop).toBeUndefined()
    expect(StyleSheet.flatten(toggle.props.style)).toMatchObject({ paddingHorizontal: 13, paddingVertical: 13 })
  })

  it('Button is role=button', async () => {
    await render(<Button title="Save" onPress={jest.fn()} />)
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy()
  })

  it('MonthBars is a single image with the sentence as its label', async () => {
    await render(<MonthBars months={[{ month: '2026-01', amount: 1 }, { month: '2026-02', amount: 2 }]} label="3 workouts from January 2026 to February 2026" />)
    expect(screen.getByRole('image', { name: '3 workouts from January 2026 to February 2026' })).toBeTruthy()
  })

  it('ProportionBar is hidden from assistive tech', async () => {
    await render(<ProportionBar segments={[{ tone: 'success', amount: 1 }]} />)
    const tree = JSON.stringify(screen.toJSON())
    expect(tree).toMatch(/accessibilityElementsHidden|aria-hidden/)
  })
})
