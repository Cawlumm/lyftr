import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { addDays, i18n, todayStr, type ExerciseBests, type Workout } from '@lyftr/shared'
import { Platform } from 'react-native'
import { client, useAuthStore, useBests, useServerStore, useSettingsStore } from '../../lib/lyftr'
import { router } from 'expo-router'
import { freeAccount } from '../../testing/freeAccount'
import { Training } from './Training'
import * as shareImage from '../yearReview/shareImage'
import { SHEET_CLOSE_MAX_MS } from '../ui/Sheet'

jest.mock('../yearReview/shareImage', () => ({
  prepareCardImage: jest.fn(async () => ({ uri: 'file:///card.png' })),
  shareCardImage: jest.fn(async () => {}),
  saveCardImage: jest.fn(async () => {}),
  canShareImageFiles: () => true,
}))

jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() }, useFocusEffect: jest.fn(), useNavigation: () => ({ getParent: () => undefined }) }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: View }
})

const TODAY = todayStr()
let id = 0
const trained = (ago: number, weight: number, reps = 8, equipment = 'barbell') => ({
  id: ++id, name: 'Push A', duration: 60, started_at: `${addDays(TODAY, -ago)}T12:00:00Z`, tz_offset_minutes: 0,
  exercises: [{ exercise_id: 1, exercise: { id: 1, name: 'Bench Press', equipment, muscle_group: 'chest' }, sets: [{ set_number: 1, weight, reps }] }],
}) as unknown as Workout

const page = async (workouts: Workout[]) => {
  jest.spyOn(client.workoutAPI, 'list').mockResolvedValue(workouts)
  await render(<Training />)
  await act(async () => {})
}

beforeEach(async () => {
  jest.restoreAllMocks()
  await i18n.changeLanguage('en')
  // A server without the route: the bars come from the workouts.
  jest.spyOn(client.statsAPI, 'bests').mockRejectedValue(new Error('404'))
  useBests.setState({ bests: null })
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, weight_unit: 'lbs', weight_hidden: false }, loaded: true, fetch: async () => {} }))
})

it('says what went up and reads out the weight really lifted, then and now', async () => {
  await page([trained(1, 190), trained(84, 175), trained(85, 45)])
  await waitFor(() => expect(screen.getByText('It went up.')).toBeTruthy())
  expect(screen.getByLabelText('Bench Press, 190 lb, 8 reps')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: '12 weeks ago' }))
  expect(screen.getByText('Twelve weeks ago')).toBeTruthy()
  expect(screen.getByLabelText('Bench Press, 175 lb, 8 reps')).toBeTruthy()
  // Only the looks with something in them are offered.
  expect(screen.queryByRole('button', { name: 'A year ago' })).toBeNull()
})

it('claims nothing about a lift that got lighter', async () => {
  await page([trained(1, 165), trained(84, 175)])
  await waitFor(() => expect(screen.getByText('Your best lifts.')).toBeTruthy())
  expect(screen.queryByText(/went up/)).toBeNull()
})

it('has no control before there are two times to compare', async () => {
  await page([trained(1, 95)])
  await waitFor(() => expect(screen.getByText('Your first bars.')).toBeTruthy())
  expect(screen.queryByRole('button', { name: 'Now' })).toBeNull()
  expect(screen.getByText(/ lb lifted, your first workout$/)).toBeTruthy()
})

it('writes kilos, and keeps the server\'s bests over what the workouts say', async () => {
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, weight_unit: 'kg' } }))
  const best = { weight: 220.462, reps: 5, day: TODAY }
  useBests.setState({ bests: [{ exercise_id: 1, name: 'Bench Press', equipment: 'barbell', bodyweight: false, best_set: best, heaviest: 220.462, now: best, sets_4: 1, sets_12: 1, sets_52: 1 }] as ExerciseBests[] })
  await page([trained(1, 95)])
  await waitFor(() => expect(screen.getByLabelText('Bench Press, 100 kg, 5 reps')).toBeTruthy())
})

it('shows the sets of each muscle, for the shortest stretch that has some until another is picked', async () => {
  const both = trained(1, 95) as any
  both.exercises.push({ exercise_id: 2, exercise: { id: 2, name: 'Squat', equipment: 'barbell', muscle_group: 'quadriceps' }, sets: [{ set_number: 1, weight: 95, reps: 8 }] })
  await page([both])
  await waitFor(() => expect(screen.getByText('Your first bars.')).toBeTruthy())
  for (const name of ['Chest', 'Quadriceps']) expect(screen.getByText(name)).toBeTruthy()
  expect(screen.getAllByText('1 set')).toHaveLength(2)
  // Nothing of Pro on a server of one's own.
  expect(screen.queryAllByTestId('pro-mark')).toHaveLength(0)
  await fireEvent.press(screen.getByRole('button', { name: 'Year' }))
  expect(screen.getByRole('button', { name: 'Year', selected: true })).toBeTruthy()
})

it('without Pro keeps to this week, and says so where it is empty', async () => {
  const before = useServerStore.getState().serverUrl
  await freeAccount()
  await page([trained(20, 95)])
  await waitFor(() => expect(screen.getByText('No sets yet this week.')).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: 'Month, Pro' }))
  expect(router.push).toHaveBeenCalledWith('/pro?from=muscles')
  expect(screen.getByText('No sets yet this week.')).toBeTruthy()
  useServerStore.setState({ serverUrl: before })
})

it('offers a way on when nothing has been trained yet', async () => {
  await page([])
  await waitFor(() => expect(screen.getByText('Your bars will hang here')).toBeTruthy())
  expect(screen.getByRole('button', { name: 'Start a workout' })).toBeTruthy()
})

it('opens the picture of the bars, with a switch for the weights', async () => {
  await page([trained(1, 190)])
  await waitFor(() => expect(screen.getByLabelText('Share your bars')).toBeTruthy())
  await fireEvent.press(screen.getByLabelText('Share your bars'))
  expect(screen.getByLabelText(/My bars, .*, Bench Press 190 lb × 8/)).toBeTruthy()
  // Hiding takes every number off the picture; the plates stay.
  await fireEvent(screen.getByRole('switch', { name: 'Hide numbers' }), 'valueChange', true)
  expect(screen.getByLabelText(/^My bars, [A-Za-z]+ \d{4}, Bench Press$/)).toBeTruthy()
})

it('on an iPhone sends the picture once its sheet has gone', async () => {
  jest.useFakeTimers()
  const os = Platform.OS
  Platform.OS = 'ios'
  try {
    await page([trained(1, 190)])
    await fireEvent.press(screen.getByLabelText('Share your bars'))
    await fireEvent.press(screen.getByText('Share picture'))
    expect(shareImage.shareCardImage).not.toHaveBeenCalled()
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS + 100) })
    expect(shareImage.shareCardImage).toHaveBeenCalledTimes(1)
  } finally {
    Platform.OS = os
    jest.useRealTimers()
  }
})

it('says what was lifted as one line with its span', async () => {
  await page([trained(1, 100), trained(3, 100)])
  await waitFor(() => expect(screen.getByText(/ lb lifted, .*2 workouts$/)).toBeTruthy())
})

it('says when the last workout was, once the last four weeks hold none', async () => {
  await page([trained(180, 95)])
  await waitFor(() => expect(screen.getByText('Nothing in the last 4 weeks.')).toBeTruthy())
  expect(screen.getByText(/^Your last workout was /)).toBeTruthy()
  // No total of nothing: no "first 0 workouts", and nothing said twice.
  expect(screen.queryByText(/first 0|No workouts/)).toBeNull()
  expect(screen.queryByText(/ lifted, /)).toBeNull()
})

it('calls nothing the first when there are older workouts than the ones counted', async () => {
  await page([trained(1, 95), trained(200, 95, 8)])
  await waitFor(() => expect(screen.getByText(/ lifted, /)).toBeTruthy())
  expect(screen.queryByText(/your first/)).toBeNull()
  expect(screen.queryByText('Your first bars.')).toBeNull()
})


it('gives the numbers on the rack room: the name gives way, never the reps', async () => {
  await page([trained(1, 95)])
  await waitFor(() => expect(screen.getByText('Your first bars.')).toBeTruthy())
  const value = screen.getByTestId('lift-value')
  expect(value.props.className.split(' ')).toEqual(expect.arrayContaining(['shrink-0', 'grow', 'text-right']))
  expect(value.props.textBreakStrategy).toBe('simple')
})

it('fails like the other whole pages do', async () => {
  // An account nothing was read for yet.
  useAuthStore.setState({ user: { id: 99 } as never })
  jest.spyOn(client.workoutAPI, 'list').mockRejectedValue(new Error('down'))
  await render(<Training />)
  await act(async () => {})
  expect(screen.getByRole('heading', { name: "Couldn't load your workouts" })).toBeTruthy()
})

it('while weight is shown, Progress switches between Training and Body weight', async () => {
  await page([])
  expect(screen.getByRole('button', { name: 'Training' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Body weight' })).toBeTruthy()
})

it('with weight hidden Progress has only Training, so no switch is drawn', async () => {
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, weight_hidden: true } }))
  await page([])
  expect(screen.queryByRole('button', { name: 'Training' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Body weight' })).toBeNull()
})
