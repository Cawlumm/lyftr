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
import { palettes, brand } from '../../theme/theme'

const flat = (style: unknown): Record<string, unknown> => Object.assign({}, ...[style].flat(3).filter(Boolean))
const channel = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const lum = (hex: string) => [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16))).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0)
const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)

const base = { step: 2, total: 4, title: 'Title', cta: { label: 'Go', onPress: jest.fn() } }

describe('OnboardingStep', () => {
  it('shows title, subtitle, body and CTA', async () => {
    await render(<OnboardingStep {...base} subtitle="Sub"><Text>body</Text></OnboardingStep>)
    expect(screen.getByRole('heading', { name: 'Title' })).toBeTruthy()
    expect(screen.getByText('Sub')).toBeTruthy()
    expect(screen.getByText('body')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Go' })).toBeTruthy()
  })

  it('progress names the step and fills the segments up to it', async () => {
    await render(<OnboardingStep {...base}><Text>x</Text></OnboardingStep>)
    const bar = screen.getByRole('progressbar')
    expect(bar.props.accessibilityLabel).toBe('Step 2 of 4')
    expect(bar.props.accessibilityValue).toMatchObject({ min: 1, max: 4, now: 2 })
    expect(screen.getAllByTestId('progress-on')).toHaveLength(2)
    expect(screen.getAllByTestId('progress-off')).toHaveLength(2)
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

  it('filled segments take the picked-row colour; empty ones hold 3:1 against the base in both themes', async () => {
    await render(<OnboardingStep {...base}><Text>x</Text></OnboardingStep>)
    expect(flat(screen.getAllByTestId('progress-on')[0].props.style).backgroundColor).toBe(palettes.light.txPrimary)
    expect(flat(screen.getAllByTestId('progress-off')[0].props.style).backgroundColor).toBe(palettes.light.txMuted)
    expect(contrast(palettes.light.txMuted, palettes.light.base)).toBeGreaterThanOrEqual(3)
    expect(contrast(palettes.dark.txMuted, palettes.dark.base)).toBeGreaterThanOrEqual(3)
    expect(contrast(brand.cyanLight, palettes.dark.base)).toBeGreaterThanOrEqual(3)
    expect(contrast(palettes.dark.border, palettes.dark.base)).toBeLessThan(3)
  })

  it('Skip is a 44px target', async () => {
    await render(<OnboardingStep {...base} onSkip={jest.fn()}><Text>x</Text></OnboardingStep>)
    expect(flat(screen.getByRole('button', { name: 'Skip' }).props.style).minHeight).toBeGreaterThanOrEqual(44)
  })
})
