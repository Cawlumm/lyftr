import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('../../lib/useMotion', () => ({ useMotion: () => require('../../theme/motion').motionFor(true) }))
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))
// Jest cannot run import(); the lazy wrapper is replaced by a stand-in that draws nothing.
jest.mock('./OptionObject', () => ({ OptionObject: () => null }))

let mockMeasurement: string | null = 'us'
jest.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'en-US', languageCode: 'en', regionCode: 'US', measurementSystem: mockMeasurement }],
  getCalendars: () => [{ timeZone: 'UTC' }],
}))

import type { Program } from '@lyftr/shared'
import { client, useAuthStore, useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { storage } from '../../lib/storage'
import { clearFlow } from './onboardingDraft'
import { OnboardingScreen } from './OnboardingScreen'
import { PLACE_EQUIPMENT } from './places'

let update: jest.Mock
let createStarter: jest.SpyInstance

const ex = (id: number, name: string, equipment: string) => ({
  id, exercise_id: id, exercise: { id, name, equipment, tracking_type: 'weight_reps' },
  sets: [1, 2, 3].map((n) => ({ id: id * 10 + n, set_number: n, target_reps: 10, target_weight: 0 })),
})
const day = (i: number, name: string, exercises: unknown[]) => ({ id: 50 + i, order_index: i, is_rest_day: exercises.length === 0, name, exercises })
const PROGRAM = {
  id: 5, name: 'Starter plan', created_at: '', current_day_index: 0,
  days: [day(0, 'Full body A', [ex(1, 'Leg Press', 'machine'), ex(2, 'Dumbbell Bench Press', 'dumbbell')]), day(1, 'Rest', []), day(2, 'Full body B', [ex(3, 'Goblet Squat', 'kettlebells')])],
} as unknown as Program
const http = (status: number, error: string, code?: string) => Object.assign(new Error('x'), { response: { status, data: { error, code } } })

// The store's own update, as far as these screens see it: the patch lands in settings.
const saves = async (patch: Record<string, unknown>) => {
  const { onboarding_done: _done, ...fields } = patch
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, ...fields } }))
}
const settle = () => new Promise((r) => setImmediate(r))

beforeEach(async () => {
  mockMeasurement = 'us'
  update = jest.fn(saves)
  useSettingsStore.setState((s) => ({ update, loaded: true, settings: { ...s.settings, weight_unit: 'lbs', goal: '', experience: '', days_per_week: 0, equipment: [] } }) as never)
  useAuthStore.setState({ user: { id: 1, email: 'a@b.c' } } as never)
  useWorkoutSession.getState().cancelSession()
  clearFlow()
  await settle()
  createStarter = jest.spyOn(client.programAPI, 'createStarter').mockResolvedValue(PROGRAM)
})
afterEach(() => {
  jest.useRealTimers()
  createStarter.mockRestore()
})

const press = async (el: Parameters<typeof fireEvent.press>[0]) => { await act(async () => { fireEvent.press(el) }) }
const cta = (name: string) => screen.getByRole('button', { name })
const heading = (name: string) => screen.getByRole('heading', { name })
const skip = () => press(cta('Skip'))
const open = async () => {
  const view = await render(<OnboardingScreen />)
  await waitFor(() => expect(screen.getByRole('progressbar')).toBeTruthy())
  return view
}
const reopen = async (view: Awaited<ReturnType<typeof open>>) => {
  await act(async () => { await settle() })
  await view.unmount()
  return open()
}
async function pickGoal() {
  await press(screen.getByRole('radio', { name: /^Build muscle/ }))
  await press(cta('Continue'))
}
async function toWhere() {
  await skip()
  await skip()
  expect(heading('Where do you train?')).toBeTruthy()
}
const building = async () => { await act(async () => { await jest.advanceTimersByTimeAsync(3000) }) }
// A new lifter in a full gym, three days: the plan as the mockup shows it.
async function toPlan() {
  await pickGoal()
  await press(screen.getByRole('radio', { name: '3 days' }))
  await press(screen.getByRole('radio', { name: /^New to lifting/ }))
  await press(cta('Continue'))
  await press(screen.getByRole('radio', { name: /^Full gym/ }))
  jest.useFakeTimers()
  await press(cta('Build my plan'))
  await building()
  expect(heading('Your first workout')).toBeTruthy()
}

// These walk the flow in real time, building included: a few seconds each on a busy machine.
jest.setTimeout(30_000)

describe('OnboardingScreen', () => {
  it('goal step: nothing picked, CTA disabled and says Choose a goal, no Back', async () => {
    await open()
    expect(screen.getAllByRole('radio')).toHaveLength(4)
    expect(screen.getAllByRole('radio').every((r) => r.props.accessibilityState.checked === false)).toBe(true)
    expect(screen.getByRole('progressbar').props.accessibilityLabel).toBe('Step 1 of 5')
    expect(cta('Choose a goal').props.accessibilityState.disabled).toBe(true)
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
    await press(cta('Choose a goal'))
    expect(update).not.toHaveBeenCalled()
  })

  it('each step saves its own answers only, and Back returns with them picked', async () => {
    await open()
    await pickGoal()
    expect(update).toHaveBeenLastCalledWith({ goal: 'build_muscle' })
    await press(screen.getByRole('radio', { name: '4 days' }))
    await press(screen.getByRole('radio', { name: /^Some experience/ }))
    await press(cta('Continue'))
    expect(update).toHaveBeenLastCalledWith({ days_per_week: 4, experience: 'some' })
    expect(heading('Where do you train?')).toBeTruthy()
    await press(cta('Back'))
    expect(screen.getByRole('radio', { name: '4 days' }).props.accessibilityState.checked).toBe(true)
  })

  it('moves on without waiting for the save', async () => {
    let release: () => void = () => {}
    update.mockImplementationOnce(() => new Promise<void>((r) => { release = r }))
    await open()
    await pickGoal()
    expect(heading('How many days a week?')).toBeTruthy()
    await press(screen.getByRole('radio', { name: '4 days' }))
    await press(cta('Continue'))
    // One request at a time: the second answer waits for the first.
    expect(heading('Where do you train?')).toBeTruthy()
    expect(update).toHaveBeenCalledTimes(1)
    await act(async () => { release() })
    expect(update).toHaveBeenLastCalledWith({ days_per_week: 4 })
  })

  it('a failed save is told on the step that is up, and Try again saves it', async () => {
    update.mockRejectedValueOnce(http(500, 'boom'))
    await open()
    await pickGoal()
    expect(heading('How many days a week?')).toBeTruthy()
    expect(screen.getByText('boom')).toBeTruthy()
    await press(cta('Try again'))
    expect(update).toHaveBeenLastCalledWith({ goal: 'build_muscle' })
    expect(screen.queryByText('boom')).toBeNull()
  })

  it('an answer whose save failed goes along with the next one', async () => {
    update.mockRejectedValueOnce(http(500, 'boom'))
    await open()
    await pickGoal()
    await press(screen.getByRole('radio', { name: '4 days' }))
    await press(cta('Continue'))
    expect(update).toHaveBeenLastCalledWith({ goal: 'build_muscle', days_per_week: 4 })
    expect(screen.queryByText('boom')).toBeNull()
  })

  it('the second half of a double tap does not skip the next question', async () => {
    await open()
    await pickGoal()
    await press(cta('Continue'))
    expect(heading('How many days a week?')).toBeTruthy()
    expect(update).toHaveBeenCalledTimes(1)
  })
})

describe('Where do you train?', () => {
  it('asks for a pick, then saves the equipment it stands for with the unit of the region', async () => {
    mockMeasurement = 'metric'
    await open()
    await toWhere()
    expect(cta('Choose a place').props.accessibilityState.disabled).toBe(true)
    await press(screen.getByRole('radio', { name: /^Dumbbells/ }))
    await press(cta('Build my plan'))
    expect(update).toHaveBeenLastCalledWith({ equipment: ['body-only', 'dumbbell'], weight_unit: 'kg' })
    expect(createStarter.mock.calls[0][0]).toMatchObject({ equipment: ['body-only', 'dumbbell'] })
  })

  it('Skip saves the unit alone and builds with no equipment', async () => {
    await open()
    await toWhere()
    await skip()
    expect(update.mock.calls).toEqual([[{ weight_unit: 'lbs' }]])
    expect(createStarter.mock.calls[0][0]).toMatchObject({ goal: 'stay_consistent', days_per_week: 3, experience: 'new', equipment: [] })
  })

  it('Let me choose opens the full list on the same step; Back returns to the places', async () => {
    await open()
    await toWhere()
    await press(screen.getByRole('radio', { name: /^Let me choose/ }))
    await press(cta('Choose equipment'))
    expect(heading('What can you use?')).toBeTruthy()
    expect(screen.getByRole('progressbar').props.accessibilityLabel).toBe('Step 3 of 5')
    expect(update).not.toHaveBeenCalled()
    expect(cta('Choose at least one').props.accessibilityState.disabled).toBe(true)
    await press(screen.getByRole('checkbox', { name: /Barbell/i }))
    await press(cta('Back'))
    expect(screen.getByRole('radio', { name: /^Let me choose/ }).props.accessibilityState.checked).toBe(true)
    await press(cta('Choose equipment'))
    await press(cta('Build my plan'))
    expect(update).toHaveBeenLastCalledWith({ equipment: ['barbell'], weight_unit: 'lbs' })
  })

  it('the list shows all ten at once', async () => {
    await open()
    await toWhere()
    await press(screen.getByRole('radio', { name: /^Let me choose/ }))
    await press(cta('Choose equipment'))
    expect(screen.getAllByRole('checkbox')).toHaveLength(10)
  })
})

describe('Your first workout', () => {
  it('shows the real first day, who it was made for and the days after it', async () => {
    await open()
    await toPlan()
    expect(screen.getByText('Day 1 of 3. Made for a new lifter in a full gym.')).toBeTruthy()
    expect(screen.getAllByTestId('plan-day')).toHaveLength(1)
    expect(screen.getByLabelText('Leg Press, 3 sets of 10 reps')).toBeTruthy()
    expect(screen.getByText('2 exercises')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull()
    await press(screen.getByText('Then: Full body B'))
    await waitFor(() => expect(screen.getByLabelText('Goblet Squat, 3 sets of 10 reps')).toBeTruthy())
  })

  it('Start has the workout running before the account says onboarding is done', async () => {
    await open()
    await toPlan()
    let running: unknown
    update.mockImplementationOnce(async () => { running = useWorkoutSession.getState().session })
    await press(cta('Start workout'))
    // Every answer goes again with it, in case an earlier save never arrived.
    expect(update).toHaveBeenLastCalledWith({ goal: 'build_muscle', days_per_week: 3, experience: 'new', equipment: PLACE_EQUIPMENT.gym, onboarding_done: true })
    expect(running).toMatchObject({ program_id: 5, program_day_id: 50, exercises: [{ exercise_id: 1 }, { exercise_id: 2 }] })
    expect(await storage.get('lyftr_onboarding_draft')).toBeNull()
    expect(createStarter).toHaveBeenCalledTimes(1)
  })

  it('a failed Start leaves no workout behind; Try again starts it', async () => {
    await open()
    await toPlan()
    update.mockRejectedValueOnce(http(500, 'boom'))
    await press(cta('Start workout'))
    expect(screen.getByText('boom')).toBeTruthy()
    expect(heading('Your first workout')).toBeTruthy()
    expect(useWorkoutSession.getState().session).toBeNull()
    await press(cta('Try again'))
    expect(useWorkoutSession.getState().session).toMatchObject({ program_day_id: 50 })
  })

  // Every settings answer replaces the lot, so one that arrives after "done" would undo it.
  it('a unit changed just before Start is answered first, so nothing reopens onboarding', async () => {
    await open()
    await toPlan()
    const answers: (() => void)[] = []
    update.mockImplementation(() => new Promise<void>((r) => { answers.push(r) }))
    const before = update.mock.calls.length
    await press(cta('Change weights to kg'))
    await press(cta('Start workout'))
    expect(update.mock.calls.slice(before)).toEqual([[{ weight_unit: 'kg' }]])
    await act(async () => { answers[0]() })
    expect(update).toHaveBeenCalledTimes(before + 2)
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ onboarding_done: true }))
    await act(async () => { answers[1]() })
    expect(update).toHaveBeenCalledTimes(before + 2)
  })

  it('a second tap on Start while an earlier save is out changes nothing, and the button says it is busy', async () => {
    await open()
    await toPlan()
    const answers: (() => void)[] = []
    update.mockImplementation(() => new Promise<void>((r) => { answers.push(r) }))
    await press(cta('Change weights to kg'))
    const start = cta('Start workout')
    // Both in one frame, before anything can be drawn again.
    await act(async () => { fireEvent.press(start); fireEvent.press(start) })
    expect(screen.getByRole('button', { name: /Start workout/ }).props.accessibilityState).toMatchObject({ disabled: true })
    expect(cta('Not now').props.accessibilityState).toMatchObject({ disabled: true })
    await act(async () => { answers[0]() })
    await act(async () => { answers[1]() })
    expect(answers).toHaveLength(2)
    expect(useWorkoutSession.getState().session).toMatchObject({ program_day_id: 50 })
  })

  it('an answer still on its way when the plan is up is waited for too, and one that failed goes with Start', async () => {
    update.mockRejectedValue(http(500, 'boom'))
    await open()
    await toPlan()
    update.mockReset()
    update.mockImplementation(saves)
    await press(cta('Start workout'))
    expect(update).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenLastCalledWith({ goal: 'build_muscle', days_per_week: 3, experience: 'new', equipment: PLACE_EQUIPMENT.gym, weight_unit: 'lbs', onboarding_done: true })
  })

  it('Not now finishes with nothing running, even after a start whose answer was lost', async () => {
    await open()
    await toPlan()
    useWorkoutSession.getState().startSession('left over', [], 5, 50)
    await press(cta('Not now'))
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ onboarding_done: true }))
    expect(useWorkoutSession.getState().session).toBeNull()
  })

  it('Change switches the unit and saves it; a failed save says so', async () => {
    await open()
    await toPlan()
    expect(screen.getByText('Weights in lb')).toBeTruthy()
    await press(cta('Change weights to kg'))
    expect(update).toHaveBeenLastCalledWith({ weight_unit: 'kg' })
    expect(screen.getByText('Weights in kg')).toBeTruthy()
    update.mockRejectedValueOnce(http(500, 'boom'))
    await press(cta('Change weights to lb'))
    expect(screen.getByText('boom')).toBeTruthy()
    await press(cta('Try again'))
    expect(screen.getByText('Weights in lb')).toBeTruthy()
  })
})

describe('a failed build', () => {
  const fail = async () => {
    await open()
    await pickGoal()
    await skip()
    await press(screen.getByRole('radio', { name: /^No equipment/ }))
    await press(cta('Build my plan'))
    await waitFor(() => expect(heading("No plan yet")).toBeTruthy())
  }

  it('Try again asks for the same plan', async () => {
    createStarter.mockRejectedValueOnce(http(500, 'builder down'))
    await fail()
    expect(screen.getByText('builder down')).toBeTruthy()
    jest.useFakeTimers()
    await press(cta('Try again'))
    await building()
    expect(createStarter.mock.calls[1][0]).toEqual(createStarter.mock.calls[0][0])
    expect(heading('Your first workout')).toBeTruthy()
  })

  it('Back changes the answers, and the plan the lost request made is replaced', async () => {
    const remove = jest.spyOn(client.programAPI, 'delete').mockResolvedValue({} as never)
    createStarter.mockRejectedValueOnce(new Error('timeout'))
    await fail()
    await press(cta('Change my answers'))
    expect(screen.getByRole('radio', { name: /^No equipment/ }).props.accessibilityState.checked).toBe(true)
    await press(screen.getByRole('radio', { name: /^Full gym/ }))
    createStarter.mockResolvedValueOnce({ ...PROGRAM, id: 4 })
    jest.useFakeTimers()
    await press(cta('Build my plan'))
    await building()
    expect(remove).toHaveBeenCalledWith(4)
    expect(createStarter.mock.calls.map(([r]) => r.equipment.length)).toEqual([1, 1, 5])
    expect(heading('Your first workout')).toBeTruthy()
    remove.mockRestore()
  })

  it('Continue without a plan finishes onboarding and never shows a plan', async () => {
    createStarter.mockRejectedValueOnce(http(500, 'builder down'))
    await fail()
    await press(cta('Continue without a plan'))
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ onboarding_done: true }))
    expect(screen.queryByRole('heading', { name: 'Your first workout' })).toBeNull()
  })
})

describe('coming back', () => {
  it('a reload opens the same step with the answers still picked', async () => {
    const view = await open()
    await pickGoal()
    await skip()
    await press(screen.getByRole('radio', { name: /^Dumbbells/ }))
    await reopen(view)
    expect(heading('Where do you train?')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /^Dumbbells/ }).props.accessibilityState.checked).toBe(true)
  })

  it('a reload while building asks for the same plan', async () => {
    createStarter.mockReturnValueOnce(new Promise(() => {}))
    const view = await open()
    await toWhere()
    await skip()
    await reopen(view)
    expect(createStarter).toHaveBeenCalledTimes(2)
    expect(createStarter.mock.calls[1][0]).toEqual(createStarter.mock.calls[0][0])
  })

  it('a reload on the last step shows the plan and asks for nothing', async () => {
    const view = await open()
    await toPlan()
    jest.useRealTimers()
    await reopen(view)
    expect(cta('Start workout')).toBeTruthy()
    expect(createStarter).toHaveBeenCalledTimes(1)
  })
})
