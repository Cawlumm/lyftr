import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('../../lib/useMotion', () => ({ useMotion: () => ({ reduced: true, base: 0 }) }))
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))
// Jest cannot run import(); the lazy wrapper is replaced by a stand-in that draws nothing.
jest.mock('./OptionObject', () => ({ OptionObject: () => null }))

import { useSettingsStore } from '../../lib/lyftr'
import { OnboardingScreen } from './OnboardingScreen'

let update: jest.Mock

beforeEach(() => {
  update = jest.fn().mockResolvedValue(undefined)
  useSettingsStore.setState({ update } as never)
})

const press = async (el: Parameters<typeof fireEvent.press>[0]) => { await act(async () => { fireEvent.press(el) }) }
const cta = (name: string) => screen.getByRole('button', { name })

async function pickGoal() {
  await press(screen.getByRole('radio', { name: /^Build muscle/ }))
}

describe('OnboardingScreen', () => {
  it('goal step: nothing picked, CTA disabled and says Choose a goal, no Back', async () => {
    await render(<OnboardingScreen />)
    expect(screen.getAllByRole('radio').every((r) => r.props.accessibilityState.checked === false)).toBe(true)
    expect(screen.getAllByRole('radio')).toHaveLength(4)
    const b = cta('Choose a goal')
    expect(b.props.accessibilityState.disabled).toBe(true)
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Skip' })).toBeTruthy()
    await press(b)
    expect(update).not.toHaveBeenCalled()
  })

  it('picking a goal enables the goal-specific CTA and saves only the goal', async () => {
    await render(<OnboardingScreen />)
    await pickGoal()
    await press(cta('Build my muscle plan'))
    expect(update).toHaveBeenCalledWith({ goal: 'build_muscle' })
    expect(screen.getByRole('heading', { name: 'How do you train?' })).toBeTruthy()
  })

  it('training saves days and experience of that step only; Back returns', async () => {
    await render(<OnboardingScreen />)
    await pickGoal()
    await press(cta('Build my muscle plan'))
    await press(screen.getByRole('radio', { name: '4 days' }))
    await press(screen.getByRole('radio', { name: /^Some experience/ }))
    await press(cta('Continue'))
    expect(update).toHaveBeenLastCalledWith({ days_per_week: 4, experience: 'some' })
    expect(screen.getByRole('heading', { name: 'What do you have access to?' })).toBeTruthy()
    await press(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('heading', { name: 'How do you train?' })).toBeTruthy()
  })

  it('equipment is multi-select checkboxes and saves the list', async () => {
    await render(<OnboardingScreen />)
    await press(screen.getByRole('button', { name: 'Skip' }))
    await press(screen.getByRole('button', { name: 'Skip' }))
    const boxes = screen.getAllByRole('checkbox')
    expect(boxes.length).toBeGreaterThan(3)
    await press(screen.getByRole('checkbox', { name: /Bodyweight|Body only/i }))
    await press(screen.getByRole('checkbox', { name: /Barbell/i }))
    await press(cta('Continue'))
    expect(update).toHaveBeenLastCalledWith({ equipment: ['body-only', 'barbell'] })
    expect(screen.getByRole('heading', { name: 'Your plan is ready' })).toBeTruthy()
  })

  it('pick, continue, back, deselect, continue sends an empty equipment list', async () => {
    await render(<OnboardingScreen />)
    await press(screen.getByRole('button', { name: 'Skip' }))
    await press(screen.getByRole('button', { name: 'Skip' }))
    await press(screen.getByRole('checkbox', { name: /Barbell/i }))
    await press(cta('Continue'))
    expect(update).toHaveBeenLastCalledWith({ equipment: ['barbell'] })
    await press(screen.getByRole('button', { name: 'Back' }))
    await press(screen.getByRole('checkbox', { name: /Barbell/i }))
    await press(cta('Continue'))
    expect(update).toHaveBeenLastCalledWith({ equipment: [] })
  })

  it('Skip after a saved pick sends nothing, so the saved answer stays', async () => {
    await render(<OnboardingScreen />)
    await press(screen.getByRole('button', { name: 'Skip' }))
    await press(screen.getByRole('button', { name: 'Skip' }))
    await press(screen.getByRole('checkbox', { name: /Barbell/i }))
    await press(cta('Continue'))
    update.mockClear()
    await press(screen.getByRole('button', { name: 'Back' }))
    await press(screen.getByRole('button', { name: 'Skip' }))
    expect(update).not.toHaveBeenCalled()
  })

  it('a long equipment list folds to six with a +N more control, and expands', async () => {
    await render(<OnboardingScreen />)
    await press(screen.getByRole('button', { name: 'Skip' }))
    await press(screen.getByRole('button', { name: 'Skip' }))
    expect(screen.getAllByRole('checkbox')).toHaveLength(6)
    await press(screen.getByRole('button', { name: /more/i }))
    expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(6)
    expect(screen.getByRole('button', { name: 'Show less' })).toBeTruthy()
  })

  it('a pick past the cut stays in view after the list folds again', async () => {
    await render(<OnboardingScreen />)
    await press(screen.getByRole('button', { name: 'Skip' }))
    await press(screen.getByRole('button', { name: 'Skip' }))
    await press(screen.getByRole('button', { name: /more/i }))
    await press(screen.getByRole('checkbox', { name: /Foam/i }))
    await press(screen.getByRole('button', { name: 'Show less' }))
    expect(screen.getAllByRole('checkbox')).toHaveLength(7)
    expect(screen.getByRole('checkbox', { name: /Foam/i, checked: true })).toBeTruthy()
  })

  it('skipping everything sends nothing per step, summary says Not chosen, final sends onboarding_done only', async () => {
    await render(<OnboardingScreen />)
    for (let i = 0; i < 3; i++) await press(screen.getByRole('button', { name: 'Skip' }))
    expect(update).not.toHaveBeenCalled()
    expect(screen.getAllByLabelText(/: Not chosen$/)).toHaveLength(3)
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull()
    await press(cta('Go to Today'))
    expect(update).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledWith({ onboarding_done: true })
  })

  it('plan summary reads back the answers', async () => {
    await render(<OnboardingScreen />)
    await pickGoal()
    await press(cta('Build my muscle plan'))
    await press(screen.getByRole('radio', { name: '3 days' }))
    await press(cta('Continue'))
    await press(cta('Continue'))
    expect(screen.getByLabelText('Goal: Build muscle')).toBeTruthy()
    expect(screen.getByLabelText('Training days: 3 days')).toBeTruthy()
    expect(screen.getByLabelText('Equipment: Not chosen')).toBeTruthy()
  })

  it('a failed save keeps the step, shows the error, and retry saves again', async () => {
    update.mockRejectedValueOnce(Object.assign(new Error('x'), { response: { status: 500, data: { error: 'boom' } } }))
    await render(<OnboardingScreen />)
    await pickGoal()
    await press(cta('Build my muscle plan'))
    expect(screen.getByRole('heading', { name: "What's your main goal?" })).toBeTruthy()
    expect(screen.getByText('boom')).toBeTruthy()
    await press(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'How do you train?' })).toBeTruthy())
    expect(update).toHaveBeenCalledTimes(2)
    expect(screen.queryByText('boom')).toBeNull()
  })

  it('a failed final save leaves the plan step and does not claim done', async () => {
    await render(<OnboardingScreen />)
    for (let i = 0; i < 3; i++) await press(screen.getByRole('button', { name: 'Skip' }))
    update.mockRejectedValueOnce(Object.assign(new Error('x'), { response: { status: 500, data: { error: 'boom' } } }))
    await press(cta('Go to Today'))
    expect(screen.getByRole('heading', { name: 'Your plan is ready' })).toBeTruthy()
    expect(screen.getByText('boom')).toBeTruthy()
  })

  it('a second tap while a save is pending does not send twice', async () => {
    let release: () => void = () => {}
    update.mockImplementationOnce(() => new Promise<void>((r) => { release = r }))
    await render(<OnboardingScreen />)
    await pickGoal()
    const b = cta('Build my muscle plan')
    await press(b)
    await press(b)
    expect(update).toHaveBeenCalledTimes(1)
    await act(async () => { release() })
    expect(screen.getByRole('heading', { name: 'How do you train?' })).toBeTruthy()
  })
})
