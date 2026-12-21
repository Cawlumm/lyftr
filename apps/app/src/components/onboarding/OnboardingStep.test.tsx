import { fireEvent, render, screen } from '@testing-library/react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('../../lib/useMotion', () => ({ useMotion: () => ({ reduced: true, base: 0 }) }))

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

import { Text } from 'react-native'
import { OnboardingStep } from './OnboardingStep'

const flat = (style: unknown): Record<string, unknown> => Object.assign({}, ...[style].flat(3).filter(Boolean))

const base = { step: 2, total: 4, title: 'Title', cta: { label: 'Go', onPress: jest.fn() } }

describe('OnboardingStep', () => {
  it('shows title, subtitle, body and CTA', async () => {
    await render(<OnboardingStep {...base} subtitle="Sub"><Text>body</Text></OnboardingStep>)
    expect(screen.getByRole('heading', { name: 'Title' })).toBeTruthy()
    expect(screen.getByText('Sub')).toBeTruthy()
    expect(screen.getByText('body')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Go' })).toBeTruthy()
  })

  it('says how far along it is, for whoever cannot see the bar', async () => {
    await render(<OnboardingStep {...base}><Text>x</Text></OnboardingStep>)
    const bar = screen.getByRole('progressbar')
    expect(bar.props.accessibilityLabel).toBe('Step 2 of 4')
    expect(bar.props.accessibilityValue).toMatchObject({ min: 1, max: 4, now: 2 })
  })

  it('Back and Skip call their handlers; none is drawn without a handler', async () => {
    const onBack = jest.fn()
    const onSkip = jest.fn()
    const view = await render(<OnboardingStep {...base} onBack={onBack} onSkip={onSkip}><Text>x</Text></OnboardingStep>)
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }))
    await fireEvent.press(screen.getByRole('button', { name: 'Skip' }))
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(onSkip).toHaveBeenCalledTimes(1)
    await view.rerender(<OnboardingStep {...base}><Text>x</Text></OnboardingStep>)
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull()
  })

  it('CTA presses when enabled and not when disabled', async () => {
    const onPress = jest.fn()
    const view = await render(<OnboardingStep {...base} cta={{ label: 'Go', onPress }}><Text>x</Text></OnboardingStep>)
    await fireEvent.press(screen.getByRole('button', { name: 'Go' }))
    expect(onPress).toHaveBeenCalledTimes(1)
    await view.rerender(<OnboardingStep {...base} cta={{ label: 'Choose a goal', onPress, disabled: true }}><Text>x</Text></OnboardingStep>)
    const cta = screen.getByRole('button', { name: 'Choose a goal' })
    expect(cta.props.accessibilityState).toMatchObject({ disabled: true })
    await fireEvent.press(cta)
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('an error shows above the CTA with a retry', async () => {
    const onRetry = jest.fn()
    await render(<OnboardingStep {...base} error="Could not save" onRetry={onRetry}><Text>x</Text></OnboardingStep>)
    expect(screen.getByText('Could not save')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('quiet actions sit under the CTA and press', async () => {
    const onPress = jest.fn()
    await render(<OnboardingStep {...base} others={[{ label: 'Not now', onPress }]}><Text>x</Text></OnboardingStep>)
    await fireEvent.press(screen.getByRole('button', { name: 'Not now' }))
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('Skip is a 44px target', async () => {
    await render(<OnboardingStep {...base} onSkip={jest.fn()}><Text>x</Text></OnboardingStep>)
    expect(flat(screen.getByRole('button', { name: 'Skip' }).props.style).minHeight).toBeGreaterThanOrEqual(44)
  })
})
