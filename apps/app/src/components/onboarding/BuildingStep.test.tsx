import { act, render, screen } from '@testing-library/react-native'

let mockReduced = false
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('../../lib/useMotion', () => ({ useMotion: () => require('../../theme/motion').motionFor(mockReduced) }))
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

import type { ComponentProps } from 'react'
import { fireEvent } from '@testing-library/react-native'
import type { Program } from '@lyftr/shared'
import { client } from '../../lib/lyftr'
import { READY_MS } from '../../theme/lyftrMotion'
import { BuildingStep } from './BuildingStep'
import { LANDED_MS, LONG_WAIT_MS } from './buildTimeline'
import { StageContext, type Stage } from './stage'
import { EMPTY_ANSWERS } from './useOnboardingFlow'

const day = (name: string, exercise: string) => ({ order_index: 0, is_rest_day: false, name, exercises: [{ exercise: { name: exercise }, sets: [] }] })
const PROGRAM = { id: 1, current_day_index: 0, days: [day('Push', 'Bench Press'), day('Pull', 'Barbell Row'), day('Legs', 'Back Squat')] } as unknown as Program
let createStarter: jest.SpyInstance
const onDone = jest.fn()
const onBuilt = jest.fn()
const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms) })

const onChangeAnswers = jest.fn()
const onWithoutPlan = jest.fn()
const step = (props: Partial<ComponentProps<typeof BuildingStep>> = {}) => (
  <BuildingStep
    step={4} total={5} answers={EMPTY_ANSWERS} clientId="c1" unsettled={null} onUnsettled={jest.fn()} program={null}
    onBuilt={onBuilt} onDone={onDone} onChangeAnswers={onChangeAnswers} onWithoutPlan={onWithoutPlan} busy={false} error={null} {...props}
  />
)
const mount = () => render(step())

beforeEach(() => {
  mockReduced = false
  jest.useFakeTimers()
  jest.clearAllMocks()
  createStarter = jest.spyOn(client.programAPI, 'createStarter')
})
afterEach(() => {
  createStarter.mockRestore()
  jest.useRealTimers()
})

// The stage as this step sees it: what it is told, and when.
const told = { ready: jest.fn(), failed: jest.fn(), words: jest.fn(), captionGap: 200, pills: true }
const staged = () => render(<StageContext.Provider value={{ building: told, compact: false, headerBand: 76 } as unknown as Stage}>{step()}</StageContext.Provider>)

describe('building', () => {
  it('asks at once, says the plan is ready when it is, then moves on once', async () => {
    createStarter.mockResolvedValue(PROGRAM)
    await staged()
    expect(createStarter).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Choosing your weekly split')).toBeTruthy()
    await advance(LANDED_MS - 10)
    expect(told.ready).not.toHaveBeenCalled()
    await advance(20)
    expect(told.ready).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Your plan is ready')).toBeTruthy()
    expect(onBuilt).toHaveBeenCalledWith(PROGRAM)
    await advance(READY_MS - 30)
    expect(onDone).not.toHaveBeenCalled()
    await advance(30)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('a slow server holds it, in words that change once, and never claims a plan', async () => {
    let resolve!: (p: Program) => void
    createStarter.mockReturnValue(new Promise<Program>((r) => (resolve = r)))
    await staged()
    await advance(LONG_WAIT_MS + 10_000)
    expect(screen.getByText('Matching your equipment')).toBeTruthy()
    expect(told.ready).not.toHaveBeenCalled()
    await act(async () => resolve(PROGRAM))
    await advance(10)
    expect(told.ready).toHaveBeenCalledTimes(1)
    await advance(READY_MS)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('announces one caption in one polite live region', async () => {
    createStarter.mockResolvedValue(PROGRAM)
    await mount()
    await advance(LANDED_MS + 10)
    const regions = screen.queryAllByText(/./, { includeHiddenElements: true }).filter((n) => n.props.accessibilityLiveRegion === 'polite')
    expect(regions).toHaveLength(1)
  })

  it('does not stage anything for a plan already built', async () => {
    await render(step({ program: PROGRAM }))
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(createStarter).not.toHaveBeenCalled()
  })

  it('reduced motion gets there too', async () => {
    mockReduced = true
    createStarter.mockResolvedValue(PROGRAM)
    await mount()
    await advance(LANDED_MS + 1000)
    expect(onDone).toHaveBeenCalledTimes(1)
  })
})

describe('a failed build', () => {
  it('says so in place of the bar, offers no Back until then, and Try again starts over', async () => {
    createStarter.mockRejectedValueOnce(new Error('down'))
    await staged()
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
    await advance(LANDED_MS + 10)
    expect(screen.getByRole('heading', { name: "No plan yet" })).toBeTruthy()
    expect(screen.queryByText('Building your plan')).toBeNull()
    expect(screen.queryByText('Choosing your weekly split')).toBeNull()
    expect(told.failed).toHaveBeenLastCalledWith(true)
    createStarter.mockResolvedValueOnce(PROGRAM)
    await act(async () => { fireEvent.press(screen.getByText('Try again')) })
    expect(createStarter).toHaveBeenCalledTimes(2)
    expect(told.failed).toHaveBeenLastCalledWith(false)
    expect(screen.queryByText('Try again')).toBeNull()
    await advance(LANDED_MS + READY_MS + 10)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('says the answers back while it builds, and keeps them in view when it fails', async () => {
    createStarter.mockRejectedValueOnce(new Error('down'))
    await render(<StageContext.Provider value={{ building: told, compact: false, headerBand: 76 } as unknown as Stage}>{step({ answers: { goal: 'get_stronger', days_per_week: 4, experience: null, place: 'custom', equipment: ['barbell'] } })}</StageContext.Provider>)
    expect(screen.getByText('Get stronger · 4 days a week · Your equipment')).toBeTruthy()
    await advance(LANDED_MS + 10)
    for (const said of ['Get stronger', '4 days', 'Your equipment']) expect(screen.getByText(said)).toBeTruthy()
  })

  it('a skipped question is left out, and with nothing answered it says what it does', async () => {
    createStarter.mockReturnValue(new Promise(() => {}))
    const none = { goal: null, days_per_week: null, experience: null, place: null, equipment: [] }
    const view = await render(step({ answers: { ...none, place: 'gym' } }))
    expect(screen.getByText('Full gym')).toBeTruthy()
    await view.rerender(step({ answers: none }))
    expect(screen.getByText('Matching exercises to what you have.')).toBeTruthy()
  })

  it('offers a change of answers (Back does the same) and going on without a plan', async () => {
    createStarter.mockRejectedValueOnce(new Error('down'))
    await mount()
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
    await advance(LANDED_MS + 10)
    for (const name of ['Change my answers', 'Back']) await act(async () => { fireEvent.press(screen.getByRole('button', { name })) })
    expect(onChangeAnswers).toHaveBeenCalledTimes(2)
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Continue without a plan' })) })
    expect(onWithoutPlan).toHaveBeenCalledTimes(1)
  })

  it('still offers Try again when the server says no plan fits, and says why that may pass', async () => {
    createStarter.mockRejectedValueOnce(Object.assign(new Error('x'), { response: { status: 422, data: { code: 'STARTER_UNAVAILABLE' } } }))
    await mount()
    await advance(LANDED_MS + 10)
    expect(screen.getByRole('heading', { name: "No plan yet" })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Change my answers' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Continue without a plan' })).toBeTruthy()
    expect(onDone).not.toHaveBeenCalled()
    expect(screen.getByText(/may still be loading/)).toBeTruthy()
    // A minute later the server has its exercises.
    createStarter.mockResolvedValueOnce(PROGRAM)
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Try again' })) })
    await advance(LANDED_MS + READY_MS + 10)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('a failed save of "without a plan" shows its own error', async () => {
    createStarter.mockRejectedValueOnce(new Error('down'))
    const view = await mount()
    await advance(LANDED_MS + 10)
    await view.rerender(step({ error: 'boom' }))
    expect(screen.getByText('boom')).toBeTruthy()
  })
})
