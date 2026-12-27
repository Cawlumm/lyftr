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

// The native half that can alert at the end of a rest: absent, as in Expo Go, unless a test says so.
const mockPhone = { supported: false, permission: 'undetermined' as 'undetermined' | 'granted' | 'denied', asked: 0, answer: true }
jest.mock('../../../modules/workout-activity', () => ({
  WorkoutActivity: {
    isSupported: () => mockPhone.supported,
    alertPermission: async () => mockPhone.permission,
    askAlertPermission: async () => { mockPhone.asked += 1; mockPhone.permission = mockPhone.answer ? 'granted' : 'denied'; return mockPhone.answer },
  },
}))

let mockMeasurement: string | null = 'us'
jest.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'en-US', languageCode: 'en', regionCode: 'US', measurementSystem: mockMeasurement }],
  getCalendars: () => [{ timeZone: 'UTC' }],
}))

import type { Program } from '@lyftr/shared'
import { client, useAuthStore, useServerStore, useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { storage } from '../../lib/storage'
import { useRestAlert } from '../../lib/restAlert'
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
// The answers kept on the phone for a later send.
const PENDING = 'lyftr_onboarding_pending:1@http://server'
const waiting = async () => JSON.parse((await storage.get(PENDING)) ?? 'null')?.answers

beforeEach(async () => {
  mockMeasurement = 'us'
  Object.assign(mockPhone, { supported: false, permission: 'undetermined', asked: 0, answer: true })
  await useRestAlert.getState().setOffer('none')
  await useRestAlert.getState().setMode('vibrate')
  update = jest.fn(saves)
  useSettingsStore.getState().reset()
  useServerStore.setState({ isHydrated: true, serverUrl: 'http://server' })
  await storage.remove(PENDING)
  useSettingsStore.setState((s) => ({ update, loaded: true, settings: { ...s.settings, weight_unit: 'lbs', goal: '', experience: '', days_per_week: 0, equipment: [] } }) as never)
  useAuthStore.setState({ user: { id: 1, email: 'a@b.c' }, isAuthenticated: true, isHydrated: true } as never)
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

// Stands before 'Your first workout': a spy on startSession there outlives its test (the store
// copies it into every later state), and after it no session can be started in this file.
describe('the buzz at the end of a rest, offered after the plan', () => {
  const BUZZ = 'Feel a buzz when your rest is over'
  // Past the moment in which a second tap on the same spot is not meant for the new page.
  const wait = async () => { await act(async () => { await jest.advanceTimersByTimeAsync(600) }) }
  const toOffer = async (button = 'Start workout') => {
    mockPhone.supported = true
    await open()
    await toPlan()
    await press(cta(button))
    expect(heading(BUZZ)).toBeTruthy()
    // Nothing has started and nothing was asked yet.
    expect(useWorkoutSession.getState().session).toBeNull()
    expect(mockPhone.asked).toBe(0)
    await wait()
  }

  it('Turn on puts the system question, then starts the workout that was chosen', async () => {
    await toOffer()
    await press(cta('Turn on'))
    await wait()
    expect(mockPhone.asked).toBe(1)
    expect(useWorkoutSession.getState().session).toMatchObject({ program_day_id: 50 })
    expect(useSettingsStore.getState()).toMatchObject({ onboardingPending: true, onboardingGate: false })
    expect(useRestAlert.getState().offer).toBe('closed')
  })

  it('a no to the system question still starts the workout', async () => {
    mockPhone.answer = false
    await toOffer()
    await press(cta('Turn on'))
    await wait()
    expect(mockPhone.asked).toBe(1)
    expect(useWorkoutSession.getState().session).toMatchObject({ program_day_id: 50 })
  })

  it('Not now asks nothing, starts the workout, and leaves one more offer for the first rest', async () => {
    await toOffer()
    await press(cta('Not now'))
    await wait()
    expect(mockPhone.asked).toBe(0)
    expect(useWorkoutSession.getState().session).toMatchObject({ program_day_id: 50 })
    expect(useRestAlert.getState().offer).toBe('declined')
  })

  it('after Not now on the plan, either answer finishes with nothing running', async () => {
    await toOffer('Not now')
    await press(cta('Turn on'))
    await wait()
    expect(mockPhone.asked).toBe(1)
    expect(useWorkoutSession.getState().session).toBeNull()
    expect(useSettingsStore.getState()).toMatchObject({ onboardingGate: false })
  })

  it('the second half of a double tap on Start does not answer the page', async () => {
    mockPhone.supported = true
    await open()
    await toPlan()
    await press(cta('Start workout'))
    await press(cta('Turn on'))
    expect(mockPhone.asked).toBe(0)
    expect(heading(BUZZ)).toBeTruthy()
    expect(useWorkoutSession.getState().session).toBeNull()
  })

  it('is skipped when the phone was already asked, when Off is chosen, and where there is no alert', async () => {
    for (const arrange of [
      () => { mockPhone.supported = true; mockPhone.permission = 'granted' },
      () => { mockPhone.supported = true; mockPhone.permission = 'denied' },
      async () => { mockPhone.supported = true; await useRestAlert.getState().setMode('off') },
      async () => { mockPhone.supported = true; await useRestAlert.getState().setOffer('closed') },
      () => { mockPhone.supported = false },
    ]) {
      Object.assign(mockPhone, { supported: false, permission: 'undetermined', asked: 0 })
      await useRestAlert.getState().setOffer('none')
      await useRestAlert.getState().setMode('vibrate')
      useSettingsStore.getState().reset()
      useSettingsStore.setState((s) => ({ update, loaded: true, settings: { ...s.settings, weight_unit: 'lbs', goal: '', experience: '', days_per_week: 0, equipment: [] } }) as never)
      useWorkoutSession.getState().cancelSession()
      clearFlow()
      await arrange()
      const view = await open()
      await toPlan()
      await press(cta('Start workout'))
      await wait()
      expect(screen.queryByText(BUZZ)).toBeNull()
      expect(useWorkoutSession.getState().session).toMatchObject({ program_day_id: 50 })
      expect(mockPhone.asked).toBe(0)
      await view.unmount()
      jest.useRealTimers()
    }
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

  it('Start runs the workout and keeps every answer on the phone, waiting for no server', async () => {
    await open()
    await toPlan()
    // A server that answers nothing from here on.
    update.mockImplementation(() => new Promise<void>(() => {}))
    const saved = update.mock.calls.length
    await press(cta('Start workout'))
    expect(useWorkoutSession.getState().session).toMatchObject({ program_id: 5, program_day_id: 50, exercises: [{ exercise_id: 1 }, { exercise_id: 2 }] })
    expect(await waiting()).toEqual({ goal: 'build_muscle', days_per_week: 3, experience: 'new', equipment: PLACE_EQUIPMENT.gym, weight_unit: 'lbs' })
    expect(useSettingsStore.getState()).toMatchObject({ onboardingPending: true, onboardingGate: false })
    // The store sends them, not this screen.
    expect(update).toHaveBeenCalledTimes(saved)
    expect(await storage.get('lyftr_onboarding_draft')).toBeNull()
    expect(createStarter).toHaveBeenCalledTimes(1)
  })

  it('a second tap on Start changes nothing', async () => {
    await open()
    await toPlan()
    const starts = jest.spyOn(useWorkoutSession.getState(), 'startSession')
    const start = cta('Start workout')
    // Both in one frame, before anything can be drawn again.
    await act(async () => { fireEvent.press(start); fireEvent.press(start) })
    expect(useWorkoutSession.getState().session).toMatchObject({ program_day_id: 50 })
    expect(starts).toHaveBeenCalledTimes(1)
    starts.mockRestore()
  })

  it('answers whose own saves failed are kept with the rest', async () => {
    update.mockRejectedValue(http(500, 'boom'))
    await open()
    await toPlan()
    // Nothing on the last step can fail any more, so it offers no retry.
    expect(screen.queryByText('boom')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    await press(cta('Start workout'))
    expect(await waiting()).toEqual({ goal: 'build_muscle', days_per_week: 3, experience: 'new', equipment: PLACE_EQUIPMENT.gym, weight_unit: 'lbs' })
  })

  it('Not now finishes with nothing running, even after a start whose answer was lost', async () => {
    await open()
    await toPlan()
    useWorkoutSession.getState().startSession('left over', [], 5, 50)
    await press(cta('Not now'))
    expect(await waiting()).toMatchObject({ goal: 'build_muscle' })
    expect(useWorkoutSession.getState().session).toBeNull()
  })

  it('Change switches the unit, and the unit chosen is kept even when its save fails', async () => {
    await open()
    await toPlan()
    expect(screen.getByText('Weights in lb')).toBeTruthy()
    // What the real store does with a save that fails: the unit goes back.
    update.mockImplementationOnce(async () => {
      useSettingsStore.setState((s) => ({ settings: { ...s.settings, weight_unit: 'lbs' } }))
      throw http(500, 'boom')
    })
    await press(cta('Change weights to kg'))
    expect(update).toHaveBeenLastCalledWith({ weight_unit: 'kg' })
    expect(screen.getByText('Weights in kg')).toBeTruthy()
    await press(cta('Start workout'))
    expect(await waiting()).toMatchObject({ weight_unit: 'kg' })
    expect(useSettingsStore.getState().settings.weight_unit).toBe('kg')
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
    expect(await waiting()).toMatchObject({ goal: 'build_muscle', equipment: ['body-only'] })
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
