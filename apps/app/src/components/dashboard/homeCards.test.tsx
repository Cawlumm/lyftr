import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { router } from 'expo-router'
import { formatDay, i18n, plannedDaysThisWeek, todayStr, type Program } from '@lyftr/shared'
import { client, useWorkoutSession } from '../../lib/lyftr'
import { NextWorkoutCard } from './NextWorkoutCard'
import { TrackCard } from './TrackCard'
import { WeekCard } from './WeekCard'

jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() } }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))

const day = (id: number, name: string) => ({
  id, order_index: id, is_rest_day: false, name,
  exercises: [{ exercise_id: 3, exercise: { id: 3, name: 'Leg Press', equipment: 'machine' }, sets: [{ id: 1, set_number: 1, target_reps: 10, target_weight: 0 }] }],
})
const plan = { id: 5, name: 'Starter plan', created_at: '', current_day_index: 0, days: [day(1, 'Full body A'), day(2, 'Full body B')] } as unknown as Program

beforeEach(async () => {
  jest.clearAllMocks()
  jest.restoreAllMocks()
  await i18n.changeLanguage('en')
})
afterEach(async () => { await act(async () => { useWorkoutSession.setState({ session: null }) }) })

describe('NextWorkoutCard', () => {
  it('has one main button, which starts the planned day and opens it', async () => {
    await render(<NextWorkoutCard next={{ kind: 'plan', program: plan, day: plan.days[0], name: 'Full body A', when: 'Your first workout' }} onBuilt={() => {}} />)
    expect(screen.getByText('1 exercise')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Start Full body A now' }))
    expect(useWorkoutSession.getState().session).toMatchObject({ program_id: 5, program_day_id: 1, plan: { day_name: 'Full body A', next_day_name: 'Full body B' } })
    expect(router.navigate).toHaveBeenLastCalledWith('/workouts/active')
  })

  it('keeps the program and the other ways to start one tap away', async () => {
    await render(<NextWorkoutCard next={{ kind: 'plan', program: plan, day: plan.days[0], name: 'Full body A', when: 'x' }} onBuilt={() => {}} />)
    await fireEvent.press(screen.getByLabelText('View Starter plan'))
    expect(router.navigate).toHaveBeenLastCalledWith('/programs/5')
    await fireEvent.press(screen.getByText('Do something else'))
    expect(router.navigate).toHaveBeenLastCalledWith('/workouts/start')
  })

  it('resumes the workout in progress', async () => {
    await render(<NextWorkoutCard next={{ kind: 'live', name: 'Full body A' }} onBuilt={() => {}} />)
    await fireEvent.press(screen.getByText('Resume'))
    expect(router.navigate).toHaveBeenLastCalledWith('/workouts/active')
  })

  it('builds a plan, retrying under the same id so there is only ever one', async () => {
    const onBuilt = jest.fn()
    const create = jest.spyOn(client.programAPI, 'createStarter').mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce(plan)
    await render(<NextWorkoutCard next={{ kind: 'build', assumed: false }} onBuilt={onBuilt} />)
    await fireEvent.press(screen.getByText('Build my plan'))
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy())
    expect(onBuilt).not.toHaveBeenCalled()
    await fireEvent.press(screen.getByText('Try again'))
    await waitFor(() => expect(onBuilt).toHaveBeenCalledWith(plan))
    expect(create.mock.calls[0][0].client_id).toBe(create.mock.calls[1][0].client_id)
  })

  it('when the server says its exercises make no plan, says why and keeps Try again', async () => {
    const onBuilt = jest.fn()
    // The server's answer, as it sends it: a catalog still loading gives this too.
    const refusal = { response: { status: 422, data: { code: 'STARTER_UNAVAILABLE', error: "We couldn't build a starter plan from the exercises available. You can create your own program.", params: {} } } }
    jest.spyOn(client.programAPI, 'createStarter').mockRejectedValueOnce(refusal).mockResolvedValueOnce(plan)
    await render(<NextWorkoutCard next={{ kind: 'build', assumed: true }} onBuilt={onBuilt} />)
    await fireEvent.press(screen.getByText('Build my plan'))
    expect(await screen.findByText(/they may still be loading/)).toBeTruthy()
    expect(screen.getByText('Do something else')).toBeTruthy()
    await fireEvent.press(screen.getByText('Try again'))
    await waitFor(() => expect(onBuilt).toHaveBeenCalledWith(plan))
  })
})

describe('WeekCard', () => {
  it('counts against the days a week, ticks the day trained and marks the days left', async () => {
    const today = todayStr()
    await render(<WeekCard trained={[today]} daysPerWeek={3} />)
    expect(screen.getByText('1 of 3 workouts')).toBeTruthy()
    expect(screen.getByLabelText(`${formatDay(today, 'weekdayLong')}, trained`)).toBeTruthy()
    for (const d of plannedDaysThisWeek({ daysPerWeek: 3, trained: [today], today })) {
      expect(screen.getByLabelText(`${formatDay(d, 'weekdayLong')}, planned`)).toBeTruthy()
    }
  })

  it('only counts without an answer, and never says "4 of 3"', async () => {
    const today = todayStr()
    const view = await render(<WeekCard trained={[today]} />)
    expect(screen.getByText('1 workout')).toBeTruthy()
    expect(screen.queryByLabelText(/planned/)).toBeNull()
    await view.unmount()
    await render(<WeekCard trained={[today, today, today, today]} daysPerWeek={3} />)
    expect(screen.getByText('4 workouts')).toBeTruthy()
  })
})

describe('TrackCard', () => {
  it('offers what is not tracked yet, and nothing once both are', async () => {
    const onLogWeight = jest.fn()
    const view = await render(<TrackCard food={false} weight onLogWeight={onLogWeight} />)
    await fireEvent.press(screen.getByText('Track body weight'))
    expect(onLogWeight).toHaveBeenCalled()
    await view.unmount()
    const food = await render(<TrackCard food weight={false} onLogWeight={onLogWeight} />)
    await fireEvent.press(screen.getByText('Track food'))
    expect(router.navigate).toHaveBeenLastCalledWith('/nutrition/log')
    await food.unmount()
    await render(<TrackCard food={false} weight={false} onLogWeight={onLogWeight} />)
    expect(screen.queryByTestId('home-track')).toBeNull()
  })
})
