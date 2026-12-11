import { fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import * as Reanimated from 'react-native-reanimated'
import { SetCheck } from './SetCheck'

jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() } }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  return { __esModule: true, ...actual, withSequence: jest.fn(actual.withSequence) }
})

let mockReduced = false
jest.mock('../../lib/useMotion', () => ({ useMotion: () => ({ reduced: mockReduced, duration: (n: number) => n, fast: 120, base: 180, slow: 250 }) }))

const bump = Reanimated.withSequence as jest.Mock
const check = (completed: boolean) => <SetCheck completed={completed} next={false} onPress={() => {}} label="Complete set 1, Bench" narrow={false} />

beforeEach(() => { bump.mockClear(); mockReduced = false })

describe('SetCheck', () => {
  it('is a button with the given label', async () => {
    await render(check(false))
    expect(screen.getByRole('button', { name: 'Complete set 1, Bench' })).toBeTruthy()
  })

  it('bumps and calls onPress when an incomplete set is pressed', async () => {
    const onPress = jest.fn()
    await render(<SetCheck completed={false} next={false} onPress={onPress} label="Complete set 1, Bench" narrow={false} />)
    await fireEvent.press(screen.getByRole('button', { name: 'Complete set 1, Bench' }))
    expect(bump).toHaveBeenCalledTimes(1)
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('does not bump when a completed set is pressed', async () => {
    const onPress = jest.fn()
    await render(<SetCheck completed next={false} onPress={onPress} label="Complete set 1, Bench" narrow={false} />)
    await fireEvent.press(screen.getByRole('button', { name: 'Complete set 1, Bench' }))
    expect(bump).not.toHaveBeenCalled()
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('does not bump when the prop changes without a press (a neighbour shifted into the row)', async () => {
    const { rerender } = await render(check(false))
    await rerender(check(true))
    await rerender(check(false))
    expect(bump).not.toHaveBeenCalled()
  })

  it('does not bump under reduced motion but still calls onPress', async () => {
    mockReduced = true
    const onPress = jest.fn()
    await render(<SetCheck completed={false} next={false} onPress={onPress} label="Complete set 1, Bench" narrow={false} />)
    await fireEvent.press(screen.getByRole('button', { name: 'Complete set 1, Bench' }))
    expect(bump).not.toHaveBeenCalled()
    expect(onPress).toHaveBeenCalledTimes(1)
  })
})
