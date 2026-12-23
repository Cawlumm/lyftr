import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { addDays, i18n, todayStr, type ExerciseBests, type Workout } from '@lyftr/shared'
import { router } from 'expo-router'
import { Platform } from 'react-native'
import { client, useBests, useSettingsStore } from '../../lib/lyftr'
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
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, weight_unit: 'lbs' }, loaded: true, fetch: async () => {} }))
})

it('says what went up and reads out the weight really lifted, then and now', async () => {
  await page([trained(1, 190), trained(84, 175), trained(85, 45)])
  await waitFor(() => expect(screen.getByText('It went up.')).toBeTruthy())
  expect(screen.getByLabelText('Bench Press, 190 lb, 8 reps')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: '12 weeks' }))
  expect(screen.getByText('Twelve weeks ago')).toBeTruthy()
  expect(screen.getByLabelText('Bench Press, 175 lb, 8 reps')).toBeTruthy()
  // Only the looks with something in them are offered.
  expect(screen.queryByRole('button', { name: 'A year' })).toBeNull()
})

it('claims nothing about a lift that got lighter', async () => {
  await page([trained(1, 165), trained(84, 175)])
  await waitFor(() => expect(screen.getByText('Your bars now.')).toBeTruthy())
  expect(screen.queryByText(/went up/)).toBeNull()
})

it('has no control before there are two times to compare', async () => {
  await page([trained(1, 95)])
  await waitFor(() => expect(screen.getByText('Your first bars.')).toBeTruthy())
  expect(screen.queryByRole('button', { name: 'Now' })).toBeNull()
  expect(screen.getByText('lb, your first workout')).toBeTruthy()
})

it('writes kilos, and keeps the server\'s bests over what the workouts say', async () => {
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, weight_unit: 'kg' } }))
  const best = { weight: 220.462, reps: 5, day: TODAY }
  useBests.setState({ bests: [{ exercise_id: 1, name: 'Bench Press', equipment: 'barbell', bodyweight: false, best_set: best, heaviest: 220.462, now: best, sets_4: 1, sets_12: 1, sets_52: 1 }] as ExerciseBests[] })
  await page([trained(1, 95)])
  await waitFor(() => expect(screen.getByLabelText('Bench Press, 100 kg, 5 reps')).toBeTruthy())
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
  expect(screen.getByLabelText(/My bars, .*, Bench Press 190 × 8/)).toBeTruthy()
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

it('picks the plate under the finger, and opens it on the second tap', async () => {
  const older = trained(3, 100)
  await page([trained(1, 190), older])
  const tower = await waitFor(() => screen.getByTestId('tower-scroll'))
  await fireEvent(tower, 'layout', { nativeEvent: { layout: { width: 390, height: 0, x: 0, y: 0 } } })
  const column = screen.getByTestId('tower-column', { includeHiddenElements: true })
  // The bottom of the column is the oldest plate.
  const tap = async () => {
    await fireEvent(column, 'pressIn', { nativeEvent: { locationY: 500 } })
    await fireEvent.press(column, { nativeEvent: {} })
  }
  await tap()
  expect(router.navigate).not.toHaveBeenCalled()
  await tap()
  expect(router.navigate).toHaveBeenCalledWith(`/workouts/${older.id}`)
})

// iOS runs 'transparent', which is clear black, through grey: a shade behind the tab bar.
it('fades into the sky from the sky\'s own colour', async () => {
  await page([trained(1, 100)])
  const colors: unknown[] = []
  const walk = (node: any) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(walk)
    colors.push(...(node.props?.colors ?? []))
    walk(node.children)
  }
  walk(screen.toJSON())
  expect(colors.length).toBeGreaterThan(0)
  // By name or as the number it is processed to.
  expect(colors.filter((c) => c === 'transparent' || c === 0)).toEqual([])
})

it('says when the last workout was, once the last four weeks hold none', async () => {
  await page([trained(180, 95)])
  await waitFor(() => expect(screen.getByText('Nothing in the last 4 weeks.')).toBeTruthy())
  expect(screen.getByText(/^Your last workout was /)).toBeTruthy()
  // No tower of nothing: no "first 0 workouts", and nothing said twice.
  expect(screen.queryByText(/first 0|No workouts/)).toBeNull()
  expect(screen.queryByText('And all of it, stacked')).toBeNull()
})

it('calls nothing the first when there are older workouts than the ones stacked', async () => {
  await page([trained(1, 95), trained(200, 95, 8)])
  await waitFor(() => expect(screen.getByText('And all of it, stacked')).toBeTruthy())
  expect(screen.queryByText(/your first/)).toBeNull()
  expect(screen.queryByText('Your first bars.')).toBeNull()
})

const hidden = { includeHiddenElements: true }
// Every picture drawn, by its file.
const buddy = () => {
  const files: string[] = []
  const walk = (node: any) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(walk)
    const source = node.props?.source
    if (source) files.push(String(source.testUri ?? source.uri ?? source))
    walk(node.children)
  }
  walk(screen.toJSON())
  return files.some((f) => f.includes('mascot-lookup'))
}
const towerShown = async (workouts: Workout[]) => {
  await page(workouts)
  await fireEvent(await waitFor(() => screen.getByTestId('tower-scroll')), 'layout', { nativeEvent: { layout: { width: 390, height: 0, x: 0, y: 0 } } })
}

it('has no line pointing from words that stand over a short tower', async () => {
  await towerShown([trained(1, 190)])
  expect(screen.queryByTestId('tower-pointer', hidden)).toBeNull()
})

it.each([['barbell', true], ['body-only', false]] as const)('stands the mascot by the tower of a %s lift: %s', async (equipment, shown) => {
  const done = trained(1, 0, 8, equipment)
  done.exercises![0].exercise!.name = 'Pullups'
  if (equipment === 'barbell') done.exercises![0].sets![0].weight = 100
  await towerShown([done])
  expect(buddy()).toBe(shown)
})
