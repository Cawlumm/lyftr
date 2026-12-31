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
import { afterOnboarding } from '../../lib/afterOnboarding'
import { storage } from '../../lib/storage'
import { useRestAlert } from '../../lib/restAlert'
import { phoneNotifications } from '../../lib/notifications'
import { Platform } from 'react-native'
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
  Date.now = () => realNow() + ahead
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
  Date.now = realNow
  jest.useRealTimers()
  createStarter.mockRestore()
})

// A second tap too soon after a page arrived is not an answer to it, so each press here comes a second
// after the last.
const realNow = Date.now
let ahead = 0
const quick = async (el: Parameters<typeof fireEvent.press>[0]) => { await act(async () => { fireEvent.press(el) }) }
const later = () => {
  if ('clock' in setTimeout) jest.setSystemTime(Date.now() + 1000)
  else ahead += 1000
}
const press = async (el: Parameters<typeof fireEvent.press>[0]) => {
  later()
  await quick(el)
}
const cta = (name: string) => screen.getByRole('button', { name })
const heading = (name: string) => screen.getByRole('heading', { name })
const skip = () => press(cta('Skip'))
const open = async () => {
  const view = await render(<OnboardingScreen />)
  await waitFor(() => expect(screen.getAllByRole('heading').length).toBeGreaterThan(0))
  return view
}
const reopen = async (view: Awaited<ReturnType<typeof open>>) => {
  await act(async () => { await settle() })
  await view.unmount()
  return open()
}
const answer = (name: RegExp) => press(screen.getByRole('radio', { name }))
const pickGoal = () => answer(/^Build muscle/)
const GEAR = 'What can you train with?'
async function toGear() {
  for (let i = 0; i < 3; i++) await skip()
  expect(heading(GEAR)).toBeTruthy()
}
const building = async () => { await act(async () => { await jest.advanceTimersByTimeAsync(3000) }) }
async function build(name: RegExp) {
  jest.useFakeTimers({ now: Date.now() + 1000 })
  await answer(name)
  await building()
}
// A new lifter in a full gym, three days: the plan as the mockup shows it.
async function toPlan() {
  await pickGoal()
  await answer(/^New to it/)
  await answer(/^3 days/)
  await build(/^A full gym/)
  expect(heading('Your plan is ready')).toBeTruthy()
}

// These walk the flow in real time, building included: a few seconds each on a busy machine.
jest.setTimeout(30_000)

describe('the questions', () => {
  it('are four, a page each, with nothing picked, no Continue, and no Back on the first', async () => {
    await open()
    const pages = [['What do you want most?', 4], ['Have you lifted before?', 3], ['How many days a week?', 5], [GEAR, 4]] as const
    for (const [i, [title, options]] of pages.entries()) {
      expect(heading(title)).toBeTruthy()
      expect(screen.getByRole('progressbar').props.accessibilityLabel).toBe(`Step ${i + 1} of 4`)
      expect(screen.getAllByRole('radio')).toHaveLength(options)
      expect(screen.getAllByRole('radio').every((r) => r.props.accessibilityState.checked === false)).toBe(true)
      expect(screen.queryByRole('button', { name: /continue|choose/i })).toBeNull()
      expect(!!screen.queryByRole('button', { name: 'Back' })).toBe(i > 0)
      if (i < 3) await skip()
    }
  })

  it('three answers stand in the middle of the room under their question', async () => {
    await open()
    await skip()
    expect(screen.getByTestId('step-middle').props.className).toContain('justify-center')
  })

  it('an answer moves on and saves itself alone, and Back returns with it picked', async () => {
    await open()
    await pickGoal()
    expect(update).toHaveBeenLastCalledWith({ goal: 'build_muscle' })
    await answer(/^Some\./)
    expect(update).toHaveBeenLastCalledWith({ experience: 'some' })
    await answer(/^4 days/)
    expect(update).toHaveBeenLastCalledWith({ days_per_week: 4 })
    expect(heading(GEAR)).toBeTruthy()
    await press(cta('Back'))
    expect(screen.getByRole('radio', { name: /^4 days/ }).props.accessibilityState.checked).toBe(true)
    // The same answer again is an answer too.
    await answer(/^4 days/)
    expect(heading(GEAR)).toBeTruthy()
  })

  it('moves on without waiting for the save', async () => {
    let release: () => void = () => {}
    update.mockImplementationOnce(() => new Promise<void>((r) => { release = r }))
    await open()
    await pickGoal()
    await answer(/^New to it/)
    await answer(/^4 days/)
    // One request at a time: the later answers wait for the first, and go together.
    expect(heading(GEAR)).toBeTruthy()
    expect(update).toHaveBeenCalledTimes(1)
    await act(async () => { release() })
    expect(update).toHaveBeenLastCalledWith({ experience: 'new', days_per_week: 4 })
  })

  it('a failed save is told on the page that is up, and Try again saves it', async () => {
    update.mockRejectedValueOnce(http(500, 'boom'))
    await open()
    await pickGoal()
    expect(screen.getByText('boom')).toBeTruthy()
    await press(cta('Try again'))
    expect(update).toHaveBeenLastCalledWith({ goal: 'build_muscle' })
    expect(screen.queryByText('boom')).toBeNull()
  })

  it('an answer whose save failed goes along with the next one', async () => {
    update.mockRejectedValueOnce(http(500, 'boom'))
    await open()
    await pickGoal()
    await answer(/^Some\./)
    expect(update).toHaveBeenLastCalledWith({ goal: 'build_muscle', experience: 'some' })
    expect(screen.queryByText('boom')).toBeNull()
  })

  it('the second half of a double tap neither answers nor skips the next question', async () => {
    await open()
    await pickGoal()
    await quick(screen.getByRole('radio', { name: /^New to it/ }))
    await quick(cta('Skip'))
    expect(heading('Have you lifted before?')).toBeTruthy()
    expect(update).toHaveBeenCalledTimes(1)
  })
})

describe('I have my own plan', () => {
  let list: jest.SpyInstance
  let create: jest.SpyInstance
  const EMPTY = { id: 8, name: 'Program 1', days: [{ id: 1, order_index: 0, exercises: [] }] }
  beforeEach(() => {
    list = jest.spyOn(client.programAPI, 'list').mockResolvedValue([])
    create = jest.spyOn(client.programAPI, 'create').mockResolvedValue(EMPTY as never)
  })
  afterEach(() => { list.mockRestore(); create.mockRestore() })

  it('makes an empty plan, asks nothing more, and the app opens on it', async () => {
    await open()
    await press(cta('I have my own plan'))
    expect(create.mock.calls[0][0]).toMatchObject({ name: 'Program 1', days: [{ exercises: [] }] })
    expect(createStarter).not.toHaveBeenCalled()
    expect(useSettingsStore.getState()).toMatchObject({ onboardingPending: true, onboardingGate: false })
    expect(afterOnboarding()).toBe('/programs/8')
  })

  it('says when it could not, and a retry opens the one the lost answer made', async () => {
    create.mockRejectedValueOnce(new Error('timeout'))
    await open()
    await press(cta('I have my own plan'))
    expect(screen.getByText("Can't reach the server right now.")).toBeTruthy()
    expect(await waiting()).toBeUndefined()
    list.mockResolvedValueOnce([EMPTY as never])
    await press(cta('Try again'))
    expect(create).toHaveBeenCalledTimes(1)
    expect(afterOnboarding()).toBe('/programs/8')
  })

  it('takes no answer while the plan is being made, and counts as some experience', async () => {
    let made: (p: never) => void = () => {}
    create.mockReturnValueOnce(new Promise((r) => { made = r }) as never)
    await open()
    await press(cta('I have my own plan'))
    await pickGoal()
    await skip()
    expect(heading('What do you want most?')).toBeTruthy()
    await act(async () => { made(EMPTY as never) })
    expect(afterOnboarding()).toBe('/programs/8')
    expect(await waiting()).toMatchObject({ experience: 'some' })
    expect(createStarter).not.toHaveBeenCalled()
  })

  it('a failed one is forgotten with the next answer', async () => {
    create.mockRejectedValueOnce(new Error('timeout'))
    await open()
    await press(cta('I have my own plan'))
    await pickGoal()
    expect(screen.queryByText("Can't reach the server right now.")).toBeNull()
  })

  it('removes the plan an unanswered request may have made, so there is one', async () => {
    const remove = jest.spyOn(client.programAPI, 'delete').mockResolvedValue({} as never)
    createStarter.mockRejectedValueOnce(new Error('timeout'))
    await open()
    await toGear()
    await build(/^A full gym/)
    await press(cta('Change my answers'))
    for (let i = 0; i < 3; i++) await press(cta('Back'))
    await press(cta('I have my own plan'))
    expect(remove.mock.calls).toEqual([[5]])
    expect(remove.mock.invocationCallOrder[0]).toBeLessThan(create.mock.invocationCallOrder[0])
    expect(afterOnboarding()).toBe('/programs/8')
    remove.mockRestore()
  })
})

describe('What can you train with?', () => {
  it('saves the equipment the card stands for with the unit of the region, and builds', async () => {
    mockMeasurement = 'metric'
    await open()
    await toGear()
    await answer(/^Dumbbells/)
    expect(update).toHaveBeenLastCalledWith({ equipment: ['body-only', 'dumbbell'], weight_unit: 'kg' })
    expect(createStarter.mock.calls[0][0]).toMatchObject({ equipment: ['body-only', 'dumbbell'] })
  })

  it('Skip everywhere saves the unit alone and builds with no equipment', async () => {
    await open()
    await toGear()
    await skip()
    expect(update.mock.calls).toEqual([[{ weight_unit: 'lbs' }]])
    expect(createStarter.mock.calls[0][0]).toMatchObject({ goal: 'stay_consistent', days_per_week: 3, experience: 'new', equipment: [] })
  })

  it('Let me choose opens the full list on the same step; Back returns to the cards', async () => {
    await open()
    await toGear()
    await answer(/^Let me choose/)
    expect(heading('What can you use?')).toBeTruthy()
    expect(screen.getAllByRole('checkbox')).toHaveLength(10)
    expect(screen.getByRole('progressbar').props.accessibilityLabel).toBe('Step 4 of 4')
    expect(update).not.toHaveBeenCalled()
    expect(cta('Choose at least one').props.accessibilityState.disabled).toBe(true)
    await press(screen.getByRole('checkbox', { name: /Barbell/i }))
    await press(cta('Back'))
    expect(screen.getByRole('radio', { name: /^Let me choose/ }).props.accessibilityState.checked).toBe(true)
    await answer(/^Let me choose/)
    await press(cta('Build my plan'))
    expect(update).toHaveBeenLastCalledWith({ equipment: ['barbell'], weight_unit: 'lbs' })
  })
})

// Stands before 'Your plan is ready': a spy on startSession there outlives its test (the store
// copies it into every later state), and after it no session can be started in this file.
describe('the buzz at the end of a rest, offered after the plan', () => {
  const BUZZ = 'Feel a buzz when your rest is over'
  // Past the moment in which a second tap on the same spot is not meant for the new page.
  const wait = async () => { await act(async () => { await jest.advanceTimersByTimeAsync(600) }) }
  const toOffer = async (button = 'Start now') => {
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

  it.each([['Allow on-time alerts', 1], ['Not now', 0]])('on Android, Turn on explains exact alarms first; %s then starts the workout', async (choice, opened) => {
    const os = Platform.OS
    Platform.OS = 'android'
    let permission: 'undetermined' | 'granted' = 'undetermined'
    const askExact = jest.fn(async () => {})
    const spies = [
      jest.spyOn(phoneNotifications, 'permission').mockImplementation(async () => permission),
      jest.spyOn(phoneNotifications, 'ask').mockImplementation(async () => { permission = 'granted'; return true }),
      jest.spyOn(phoneNotifications, 'exact').mockResolvedValue(false),
      jest.spyOn(phoneNotifications, 'askExact').mockImplementation(askExact),
    ]
    await storage.remove('lyftr_rest_alert_exact_asked')
    try {
      await toOffer()
      await press(cta('Turn on'))
      await wait()
      expect(screen.getByText('Alert on time?')).toBeTruthy()
      expect(useWorkoutSession.getState().session).toBeNull()
      // The page under the sheet has a "Not now" of its own.
      await press(screen.getAllByText(choice).at(-1)!)
      await wait()
      expect(askExact).toHaveBeenCalledTimes(opened)
      expect(useWorkoutSession.getState().session).toMatchObject({ program_day_id: 50 })
    } finally {
      Platform.OS = os
      spies.forEach((spy) => spy.mockRestore())
    }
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

  it('after Save it for later on the plan, either answer finishes with nothing running', async () => {
    await toOffer('Save it for later')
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
    await press(cta('Start now'))
    await quick(cta('Turn on'))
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
      await press(cta('Start now'))
      await wait()
      expect(screen.queryByText(BUZZ)).toBeNull()
      expect(useWorkoutSession.getState().session).toMatchObject({ program_day_id: 50 })
      expect(mockPhone.asked).toBe(0)
      await view.unmount()
      jest.useRealTimers()
    }
  })
})

describe('Your plan is ready', () => {
  it('shows the real first day by its number and its name, about how long it takes, and the days after it', async () => {
    await open()
    await toPlan()
    expect(screen.getAllByTestId('plan-day')).toHaveLength(1)
    expect(heading('Day 1: Full body A')).toBeTruthy()
    expect(screen.getByText('2 exercises, about 15 min')).toBeTruthy()
    expect(screen.getByLabelText('Leg Press, 3 sets of 10 reps')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull()
    await press(screen.getByText('Then day 2'))
    await waitFor(() => expect(screen.getByLabelText('Goblet Squat, 3 sets of 10 reps')).toBeTruthy())
    expect(heading('Day 2: Full body B')).toBeTruthy()
  })

  // In one sideways row two answers filled a narrow phone and nothing showed there were more.
  it('shows every answer to change, wrapping where one row is too narrow', async () => {
    await open()
    await toPlan()
    const chips = screen.getByTestId('answer-chips')
    expect(chips.props.horizontal).toBeFalsy()
    expect(chips.props.className).toContain('flex-wrap')
    expect(screen.queryByText('Tap an answer to change it.')).toBeNull()
  })

  it('a skipped question is said as what the plan took it to be', async () => {
    await open()
    await toGear()
    jest.useFakeTimers({ now: Date.now() + 1000 })
    await skip()
    await building()
    for (const said of ['Just stay fit', 'New to lifting', '3 days', 'No equipment']) expect(cta(`${said}. Change this answer`)).toBeTruthy()
  })

  it('Start runs the workout and keeps every answer on the phone, waiting for no server', async () => {
    await open()
    await toPlan()
    // A server that answers nothing from here on.
    update.mockImplementation(() => new Promise<void>(() => {}))
    const saved = update.mock.calls.length
    await press(cta('Start now'))
    expect(useWorkoutSession.getState().session).toMatchObject({ program_id: 5, program_day_id: 50, exercises: [{ exercise_id: 1 }, { exercise_id: 2 }] })
    expect(await waiting()).toEqual({ goal: 'build_muscle', days_per_week: 3, experience: 'new', equipment: PLACE_EQUIPMENT.gym, weight_unit: 'lbs' })
    expect(useSettingsStore.getState()).toMatchObject({ onboardingPending: true, onboardingGate: false })
    // The store sends them, not this screen.
    expect(update).toHaveBeenCalledTimes(saved)
    expect(await storage.get('lyftr_onboarding_draft')).toBeNull()
    expect(createStarter).toHaveBeenCalledTimes(1)
  })

  it('the second half of the tap that led here starts nothing', async () => {
    await open()
    await toPlan()
    await press(cta('Full gym. Change this answer'))
    await answer(/^A full gym/)
    await quick(cta('Start now'))
    expect(useWorkoutSession.getState().session).toBeNull()
    expect(heading('Your plan is ready')).toBeTruthy()
  })

  it('a second tap on Start changes nothing', async () => {
    await open()
    await toPlan()
    const { startSession } = useWorkoutSession.getState()
    const starts = jest.fn(startSession)
    useWorkoutSession.setState({ startSession: starts })
    const start = cta('Start now')
    later()
    // Both in one frame, before anything can be drawn again.
    await act(async () => { fireEvent.press(start); fireEvent.press(start) })
    expect(useWorkoutSession.getState().session).toMatchObject({ program_day_id: 50 })
    expect(starts).toHaveBeenCalledTimes(1)
    useWorkoutSession.setState({ startSession })
  })

  it('answers whose own saves failed are kept with the rest', async () => {
    update.mockRejectedValue(http(500, 'boom'))
    await open()
    await toPlan()
    // Nothing on the last step can fail any more, so it offers no retry.
    expect(screen.queryByText('boom')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    await press(cta('Start now'))
    expect(await waiting()).toEqual({ goal: 'build_muscle', days_per_week: 3, experience: 'new', equipment: PLACE_EQUIPMENT.gym, weight_unit: 'lbs' })
  })

  it('Save it for later finishes with nothing running, even after a start whose answer was lost', async () => {
    await open()
    await toPlan()
    useWorkoutSession.getState().startSession('left over', [], 5, 50)
    await press(cta('Save it for later'))
    expect(await waiting()).toMatchObject({ goal: 'build_muscle' })
    expect(useWorkoutSession.getState().session).toBeNull()
  })
})

describe('changing an answer on the plan', () => {
  const change = (said: string) => press(cta(`${said}. Change this answer`))

  it('opens its question with the answer picked, no Skip and no count; Back changes nothing', async () => {
    await open()
    await toPlan()
    const saved = update.mock.calls.length
    await change('3 days')
    expect(heading('How many days a week?')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /^3 days/ }).props.accessibilityState.checked).toBe(true)
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull()
    expect(screen.queryByRole('progressbar')).toBeNull()
    await press(cta('Back'))
    expect(heading('Your plan is ready')).toBeTruthy()
    await change('Build muscle')
    // Someone with a plan here is not offered an empty one.
    expect(screen.queryByRole('button', { name: 'I have my own plan' })).toBeNull()
    await answer(/^Build muscle/)
    expect(heading('Your plan is ready')).toBeTruthy()
    expect(update.mock.calls.length).toBeLessThanOrEqual(saved + 1)
    expect(createStarter).toHaveBeenCalledTimes(1)
  })

  it('another answer makes the plan anew, and the one before it is removed', async () => {
    const remove = jest.spyOn(client.programAPI, 'delete').mockResolvedValue({} as never)
    await open()
    await toPlan()
    const [first] = createStarter.mock.calls[0]
    await change('3 days')
    createStarter.mockResolvedValueOnce(PROGRAM).mockResolvedValueOnce({ ...PROGRAM, id: 6 })
    await answer(/^4 days/)
    await building()
    expect(heading('Your plan is ready')).toBeTruthy()
    // The old request again, for the id of the plan it made; that one is deleted; then the new one.
    expect(createStarter.mock.calls.slice(1).map(([r]) => r)).toEqual([first, { ...first, days_per_week: 4 }])
    expect(remove.mock.calls).toEqual([[5]])
    expect(cta('4 days. Change this answer')).toBeTruthy()
    await press(cta('Start now'))
    expect(useWorkoutSession.getState().session).toMatchObject({ program_id: 6 })
    remove.mockRestore()
  })

  it('a reload half way keeps the plan, and Back still returns to it', async () => {
    const view = await open()
    await toPlan()
    await change('Full gym')
    await answer(/^Let me choose/)
    jest.useRealTimers()
    await reopen(view)
    await press(cta('Back'))
    await press(cta('Back'))
    expect(cta('Full gym. Change this answer')).toBeTruthy()
    expect(createStarter).toHaveBeenCalledTimes(1)
  })
})

describe('a failed build', () => {
  const fail = async () => {
    await open()
    await pickGoal()
    await skip()
    await skip()
    await answer(/^Nothing/)
    await waitFor(() => expect(heading('No plan yet')).toBeTruthy())
  }

  it('Try again asks for the same plan', async () => {
    createStarter.mockRejectedValueOnce(http(500, 'builder down'))
    await fail()
    expect(screen.getByText('builder down')).toBeTruthy()
    jest.useFakeTimers({ now: Date.now() + 1000 })
    await press(cta('Try again'))
    await building()
    expect(createStarter.mock.calls[1][0]).toEqual(createStarter.mock.calls[0][0])
    expect(heading('Your plan is ready')).toBeTruthy()
  })

  it('Back changes the answers, and the plan the lost request made is replaced', async () => {
    const remove = jest.spyOn(client.programAPI, 'delete').mockResolvedValue({} as never)
    createStarter.mockRejectedValueOnce(new Error('timeout'))
    await fail()
    await press(cta('Change my answers'))
    expect(screen.getByRole('radio', { name: /^Nothing/ }).props.accessibilityState.checked).toBe(true)
    createStarter.mockResolvedValueOnce({ ...PROGRAM, id: 4 })
    await build(/^A full gym/)
    expect(remove).toHaveBeenCalledWith(4)
    expect(createStarter.mock.calls.map(([r]) => r.equipment.length)).toEqual([1, 1, 5])
    expect(heading('Your plan is ready')).toBeTruthy()
    remove.mockRestore()
  })

  it('Continue without a plan finishes onboarding and never shows a plan', async () => {
    createStarter.mockRejectedValueOnce(http(500, 'builder down'))
    await fail()
    await press(cta('Continue without a plan'))
    expect(await waiting()).toMatchObject({ goal: 'build_muscle', equipment: ['body-only'] })
    expect(screen.queryByRole('heading', { name: 'Your plan is ready' })).toBeNull()
  })
})

describe('coming back', () => {
  it('a reload opens the same step with the answers still picked', async () => {
    const view = await open()
    await pickGoal()
    await answer(/^Some\./)
    await press(cta('Back'))
    await reopen(view)
    expect(heading('Have you lifted before?')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /^Some\./ }).props.accessibilityState.checked).toBe(true)
  })

  it('a reload while building asks for the same plan', async () => {
    createStarter.mockReturnValueOnce(new Promise(() => {}))
    const view = await open()
    await toGear()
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
    expect(cta('Start now')).toBeTruthy()
    expect(createStarter).toHaveBeenCalledTimes(1)
  })
})
