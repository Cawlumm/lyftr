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

let mockMeasurement: string | null = 'us'
jest.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'en-US', languageCode: 'en', measurementSystem: mockMeasurement }],
  getCalendars: () => [{ timeZone: 'UTC' }],
}))

import type { Program } from '@lyftr/shared'
import { client, useSettingsStore } from '../../lib/lyftr'
import { OnboardingScreen } from './OnboardingScreen'

let update: jest.Mock
let createStarter: jest.SpyInstance

const PROGRAM = {
  id: 5,
  name: 'Starter plan',
  created_at: '',
  current_day_index: 0,
  days: [
    { order_index: 0, is_rest_day: false, name: 'Upper A', exercises: [{}, {}, {}, {}, {}] },
    { order_index: 1, is_rest_day: false, name: 'Lower A', exercises: [{}] },
    { order_index: 2, is_rest_day: true, name: 'Rest', exercises: [] },
  ],
} as unknown as Program
const networkDown = () => Object.assign(new Error('x'), { response: { status: 500, data: { error: 'builder down' } } })

beforeEach(() => {
  mockMeasurement = 'us'
  update = jest.fn().mockResolvedValue(undefined)
  useSettingsStore.setState({ update } as never)
  createStarter = jest.spyOn(client.programAPI, 'createStarter').mockRejectedValue(networkDown())
})
afterEach(() => {
  jest.useRealTimers()
  createStarter.mockRestore()
})

const SKIP_LINK = "Skip. I'll build my own later"
// From the first screen to the plan with every question skipped and the plan failing: the way out is the skip link.
async function skipToPlan() {
  for (let i = 0; i < 4; i++) await press(screen.getByRole('button', { name: 'Skip' }))
  await waitFor(() => expect(screen.getByRole('button', { name: SKIP_LINK })).toBeTruthy())
  await press(screen.getByRole('button', { name: SKIP_LINK }))
}
// Answers a goal, then skips to the building screen and lets a good request through.
async function buildPlan() {
  jest.useFakeTimers()
  createStarter.mockResolvedValue(PROGRAM)
  await pickGoal()
  await press(cta('Build my muscle plan'))
  for (let i = 0; i < 3; i++) await press(screen.getByRole('button', { name: 'Skip' }))
  await act(async () => { await jest.advanceTimersByTimeAsync(1500) })
}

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
    expect(screen.getByRole('heading', { name: 'Which units do you use?' })).toBeTruthy()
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

  it('skipping everything sends only the shown unit, summary says Not chosen, final sends onboarding_done only', async () => {
    await render(<OnboardingScreen />)
    await skipToPlan()
    expect(update).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledWith({ weight_unit: 'lbs' })
    update.mockClear()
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
    await press(cta('Continue'))
    await waitFor(() => expect(screen.getByRole('button', { name: SKIP_LINK })).toBeTruthy())
    await press(screen.getByRole('button', { name: SKIP_LINK }))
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
    await skipToPlan()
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

  describe('units', () => {
    const toUnits = async () => {
      await render(<OnboardingScreen />)
      await press(screen.getByRole('button', { name: 'Skip' }))
      await press(screen.getByRole('button', { name: 'Skip' }))
      await press(screen.getByRole('button', { name: 'Skip' }))
    }

    it('preselects pounds on a US device, and Continue saves the preselected unit', async () => {
      await toUnits()
      expect(screen.getByRole('radio', { name: /^Pounds/ }).props.accessibilityState.checked).toBe(true)
      expect(screen.getByRole('radio', { name: /^Kilograms/ }).props.accessibilityState.checked).toBe(false)
      await press(cta('Continue'))
      expect(update).toHaveBeenLastCalledWith({ weight_unit: 'lbs' })
    })

    it('preselects kilograms on a metric device', async () => {
      mockMeasurement = 'metric'
      await toUnits()
      expect(screen.getByRole('radio', { name: /^Kilograms/ }).props.accessibilityState.checked).toBe(true)
      await press(cta('Continue'))
      expect(update).toHaveBeenLastCalledWith({ weight_unit: 'kg' })
    })

    it('a pick changes the saved unit', async () => {
      await toUnits()
      await press(screen.getByRole('radio', { name: /^Kilograms/ }))
      expect(screen.getByRole('radio', { name: /^Kilograms/ }).props.accessibilityState.checked).toBe(true)
      await press(cta('Continue'))
      expect(update).toHaveBeenLastCalledWith({ weight_unit: 'kg' })
    })

    it('Skip keeps the unit the screen showed and moves to building', async () => {
      mockMeasurement = 'metric'
      await toUnits()
      await press(screen.getByRole('button', { name: 'Skip' }))
      expect(update).toHaveBeenLastCalledWith({ weight_unit: 'kg' })
      expect(screen.getByRole('heading', { name: 'Building your plan' })).toBeTruthy()
    })
  })

  describe('building', () => {
    it('sends the answers with one client id, hides Back and Skip, and holds for the minimum time', async () => {
      jest.useFakeTimers()
      createStarter.mockResolvedValue(PROGRAM)
      await render(<OnboardingScreen />)
      await pickGoal()
      await press(cta('Build my muscle plan'))
      await press(screen.getByRole('radio', { name: '4 days' }))
      await press(screen.getByRole('radio', { name: /^Some experience/ }))
      await press(cta('Continue'))
      await press(screen.getByRole('checkbox', { name: /Barbell/i }))
      await press(cta('Continue'))
      await press(cta('Continue'))
      expect(screen.getByRole('heading', { name: 'Building your plan' })).toBeTruthy()
      expect(createStarter).toHaveBeenCalledTimes(1)
      expect(createStarter.mock.calls[0][0]).toMatchObject({
        goal: 'build_muscle',
        days_per_week: 4,
        experience: 'some',
        equipment: ['barbell'],
        client_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      })
      expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull()
      expect(screen.getByText('Choosing your weekly split')).toBeTruthy()
      expect(screen.getByText('Saving your plan')).toBeTruthy()
      // The answer came at once, but the screen holds.
      await act(async () => { await jest.advanceTimersByTimeAsync(500) })
      expect(screen.getByRole('heading', { name: 'Building your plan' })).toBeTruthy()
      await act(async () => { await jest.advanceTimersByTimeAsync(1000) })
      expect(screen.getByRole('heading', { name: 'Your plan is ready' })).toBeTruthy()
    })

    it('plan shows the real program: day names and exercise counts, no Back', async () => {
      await render(<OnboardingScreen />)
      await buildPlan()
      expect(screen.getAllByTestId('plan-day')).toHaveLength(2)
      expect(screen.getByLabelText('Upper A: 5 exercises')).toBeTruthy()
      expect(screen.getByLabelText('Lower A: 1 exercise')).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
      expect(screen.queryByLabelText(/: Not chosen$/)).toBeNull()
    })

    it('a failed request shows the error, Try again asks again with the same client id, then continues', async () => {
      await render(<OnboardingScreen />)
      for (let i = 0; i < 4; i++) await press(screen.getByRole('button', { name: 'Skip' }))
      await waitFor(() => expect(screen.getByText('builder down')).toBeTruthy())
      expect(screen.getByRole('heading', { name: 'Building your plan' })).toBeTruthy()
      expect(screen.getByRole('button', { name: SKIP_LINK })).toBeTruthy()
      jest.useFakeTimers()
      createStarter.mockResolvedValueOnce(PROGRAM)
      await press(screen.getByRole('button', { name: 'Try again' }))
      await act(async () => { await jest.advanceTimersByTimeAsync(1500) })
      expect(createStarter).toHaveBeenCalledTimes(2)
      expect(createStarter.mock.calls[1][0].client_id).toBe(createStarter.mock.calls[0][0].client_id)
      expect(screen.getByRole('heading', { name: 'Your plan is ready' })).toBeTruthy()
      expect(screen.getAllByTestId('plan-day')).toHaveLength(2)
    })

    it('the skip link goes to the plan with no program and the answers summary', async () => {
      await render(<OnboardingScreen />)
      await skipToPlan()
      expect(screen.getByRole('heading', { name: 'Your plan is ready' })).toBeTruthy()
      expect(screen.queryAllByTestId('plan-day')).toHaveLength(0)
      expect(screen.getAllByLabelText(/: Not chosen$/)).toHaveLength(3)
    })

    it('finishing from the plan sends onboarding_done and never asks the server again', async () => {
      await render(<OnboardingScreen />)
      await buildPlan()
      await press(cta('Go to Today'))
      expect(update).toHaveBeenLastCalledWith({ onboarding_done: true })
      expect(createStarter).toHaveBeenCalledTimes(1)
    })
  })
})
