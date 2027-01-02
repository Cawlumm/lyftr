import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { AppState } from 'react-native'
import { router } from 'expo-router'
import { addDays, daysAgoStr, i18n, todayStr, type Program, type Workout } from '@lyftr/shared'
import { client, useAuthStore, useServerStore, useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { BAR, TabBarInsetContext } from '../shell/barLayout'
import { Home } from './Home'

let mockStrip: string | null = null
jest.mock('../../shop/goals', () => {
  const actual = jest.requireActual('../../shop/goals')
  const { Text } = jest.requireActual('react-native')
  return { ...actual, useHomeGoal: (on: never) => (mockStrip ? { strip: <Text>{mockStrip}</Text>, takeover: null } : actual.useHomeGoal(on)) }
})
jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() }, useFocusEffect: jest.fn() }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: View }
})
jest.mock('../yearReview/YearReviewBanner', () => ({ useYearReviewBanner: () => ({ pending: false, show: false }), YearReviewBanner: () => null }))
jest.mock('./QuickWeighInSheet', () => ({ QuickWeighInSheet: () => null }))

const day = (id: number, name: string) => ({
  id, order_index: id, is_rest_day: false, name,
  exercises: [{ exercise_id: 3, exercise: { id: 3, name: 'Leg Press' }, sets: [{ id: 1, set_number: 1 }, { id: 2, set_number: 2 }] }],
})
const plan = { id: 5, name: 'Starter plan', created_at: '', current_day_index: 0, days: [day(1, 'Push A'), day(2, 'Pull A')] } as unknown as Program
const trainedOn = (on: string, id = 1) => ({ id, name: 'W', started_at: `${on}T12:00:00Z`, tz_offset_minutes: 0, duration: 60, exercises: [{ exercise: { id: 3 }, sets: [{ set_number: 1 }] }] }) as unknown as Workout
// Due whoever asks: only Home keeps it from a server account.
jest.mock('./BackupReminder', () => {
  const { Text } = require('react-native')
  return { BackupReminder: () => <Text>reminder card</Text> }
})
const food = { date: '', total_calories: 1640, total_protein: 10, total_carbs: 10, total_fat: 10, total_fiber: 0, workout_count: 0 }

function server({ workouts = [] as Workout[], programs = [plan], stats = food as typeof food | Error } = {}) {
  jest.spyOn(client.workoutAPI, 'list').mockResolvedValue(workouts)
  jest.spyOn(client.programAPI, 'list').mockResolvedValue(programs)
  jest.spyOn(client.foodAPI, 'stats').mockImplementation(() => (stats instanceof Error ? Promise.reject(stats) : Promise.resolve(stats)))
  jest.spyOn(client.foodAPI, 'history').mockResolvedValue([])
  jest.spyOn(client.weightAPI, 'list').mockResolvedValue([])
  jest.spyOn(client.weightAPI, 'stats').mockResolvedValue(null as never)
}
const settings = (over: object = {}) => useSettingsStore.setState((s) => ({
  settings: { ...s.settings, weight_unit: 'lbs', days_per_week: 3, food_hidden: false, weight_hidden: false, calorie_target: 2300, onboarded_at: 'x', ...over },
  loaded: true, fetch: async () => {},
}))
const home = async () => {
  await render(<Home />)
  await waitFor(() => expect(screen.getByTestId('home-next')).toBeTruthy())
}

beforeEach(async () => {
  jest.restoreAllMocks()
  jest.clearAllMocks()
  await i18n.changeLanguage('en')
  useAuthStore.setState({ place: 'server' })
  settings()
})
afterEach(async () => { await act(async () => { useWorkoutSession.setState({ session: null }) }) })

it('a plan not begun: ready when they are, on no day, and Start begins it at once', async () => {
  server()
  await home()
  expect(screen.getByRole('heading', { name: 'Day 1 is ready when you are' })).toBeTruthy()
  expect(screen.getByText(/^Push A, 1 exercise, about 5 min\.\s.+ first\.$/)).toBeTruthy()
  await fireEvent.press(screen.getByText('See the whole plan'))
  expect(router.navigate).toHaveBeenLastCalledWith('/programs/5')
  await fireEvent.press(screen.getByRole('button', { name: 'Start day 1' }))
  expect(useWorkoutSession.getState().session).toMatchObject({ program_id: 5, program_day_id: 1 })
  expect(router.navigate).toHaveBeenLastCalledWith('/workouts/active')
})

it('while everything is new, the running day keeps its number', async () => {
  server()
  useWorkoutSession.setState({ session: { name: 'Push A', started_at: new Date().toISOString(), tz_offset_minutes: 0, exercises: [], program_id: 5, program_day_id: 1 } as never })
  await home()
  expect(screen.getByRole('heading', { name: 'Day 1: Push A' })).toBeTruthy()
})

it('says what the next thing on the way up takes, in training days', async () => {
  server()
  await home()
  expect(screen.getByText('Each training day adds a plate. 4 more and your stack is as tall as a step.')).toBeTruthy()
})

it('with no plan and no workout there is nothing to climb yet, only him', async () => {
  server({ programs: [] })
  await home()
  expect(screen.getByTestId('stack-figure')).toBeTruthy()
  expect(screen.queryByText(/training day/)).toBeNull()
  expect(screen.queryByTestId('home-plates')).toBeNull()
})

it('a day picked for it is said, and can be another one', async () => {
  server()
  await home()
  await fireEvent.press(screen.getByText('Pick a day for it'))
  await fireEvent.press(await screen.findByRole('button', { name: 'Tomorrow' }))
  expect(screen.getByText(/^Tomorrow: Push A, 1 exercise, about 5 min/)).toBeTruthy()
  expect(screen.getByText('Pick another day')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Start day 1' })).toBeTruthy()
})

it('something else, and a food line with its quick add', async () => {
  server({ workouts: [trainedOn(daysAgoStr(20))] })
  await home()
  await fireEvent.press(screen.getByText('Do something else'))
  expect(router.navigate).toHaveBeenLastCalledWith('/workouts/start')
  expect(screen.getByText('1,640')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Log food' }))
  expect(router.navigate).toHaveBeenLastCalledWith('/nutrition/log')
  expect(screen.getByText('Body weight')).toBeTruthy()
})

it('food not tracked: no food line, nor an offer to track it', async () => {
  settings({ food_hidden: true })
  server()
  await home()
  expect(screen.queryByText('1,640')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Log food' })).toBeNull()
  expect(screen.queryByText('Food')).toBeNull()
  expect(screen.getByText('Body weight')).toBeTruthy()
})

it('weight hidden: no weight line, nor an offer to track it', async () => {
  settings({ weight_hidden: true })
  server()
  await home()
  expect(screen.queryByText('Body weight')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Log weight' })).toBeNull()
  expect(screen.getByText('1,640')).toBeTruthy()
})

it('weight hidden: under the goal strip only food is offered', async () => {
  mockStrip = 'goal strip'
  server({ stats: { ...food, total_calories: 0, total_protein: 0, total_carbs: 0, total_fat: 0 } })
  settings({ weight_hidden: true, targets_chosen: false })
  await home()
  expect(screen.getByText('Food')).toBeTruthy()
  expect(screen.queryByText('Body weight')).toBeNull()
  mockStrip = null
})

it('weight hidden: a weigh-in already logged stays off Home', async () => {
  settings({ weight_hidden: true })
  server()
  jest.spyOn(client.weightAPI, 'list').mockResolvedValue([weighed(0, 180), weighed(8, 182)] as never)
  jest.spyOn(client.weightAPI, 'stats').mockResolvedValue({ total_entries: 2, change_7d: 0 } as never)
  await home()
  expect(screen.queryByText('About 2 lb less than a week ago')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Log weight' })).toBeNull()
})

it('weight hidden: a failed weigh-in read does not say so', async () => {
  settings({ weight_hidden: true })
  server()
  jest.spyOn(client.weightAPI, 'list').mockRejectedValue(new Error('down'))
  await home()
  expect(screen.queryByText('Body weight did not come')).toBeNull()
})

it('a day off names the next one and only offers to train anyway', async () => {
  server({ workouts: [trainedOn(daysAgoStr(1))] })
  await home()
  // With one workout yesterday out of three a week, today is for rest.
  expect(screen.getByRole('heading', { name: 'Rest day' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Train anyway' })).toBeTruthy()
  expect(screen.queryByText('Do something else')).toBeNull()
})

it('a finished week is a finished week', async () => {
  settings({ days_per_week: 1 })
  server({ workouts: [trainedOn(todayStr())] })
  await home()
  expect(screen.getByRole('heading', { name: 'Week done' })).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Do an extra workout' }))
  expect(router.navigate).toHaveBeenLastCalledWith('/workouts/start')
})

it('a trained day on the rack opens its workout', async () => {
  server({ workouts: [trainedOn(todayStr(), 9)] })
  await home()
  await fireEvent.press(screen.getByLabelText('Today, trained, 1 set'))
  expect(router.navigate).toHaveBeenLastCalledWith('/workouts/9')
  expect(addDays(todayStr(), 0)).toBe(todayStr())
})

it('a workout running: the button goes back to it', async () => {
  server()
  useWorkoutSession.setState({ session: { name: 'Legs', started_at: new Date().toISOString(), tz_offset_minutes: 0, exercises: [] } })
  await home()
  await fireEvent.press(screen.getByRole('button', { name: /^Back to Legs, \d/ }))
  expect(router.navigate).toHaveBeenLastCalledWith('/workouts/active')
})

it('a part that did not come is said in its place, not read as zero', async () => {
  server({ stats: new Error('down') })
  await home()
  expect(screen.getByText('Food did not come')).toBeTruthy()
  expect(screen.queryByText('kcal eaten')).toBeNull()
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
})

it('without a program, offers to build one', async () => {
  server({ programs: [] })
  await home()
  expect(screen.getByRole('button', { name: 'Build my plan' })).toBeTruthy()
})

it('when nothing came, the whole page says so', async () => {
  server()
  jest.spyOn(client.workoutAPI, 'list').mockRejectedValue(new Error('offline'))
  await render(<Home />)
  expect(await screen.findByText("Couldn't load your dashboard")).toBeTruthy()
})

// The app closed by the phone in the middle of a workout, and opened again where there is no signal.
it('when nothing came and a workout is running, leads back to it', async () => {
  server()
  jest.spyOn(client.workoutAPI, 'list').mockRejectedValue(new Error('offline'))
  useWorkoutSession.setState({ session: { name: 'Legs', started_at: new Date().toISOString(), tz_offset_minutes: 0, exercises: [] } })
  await render(<Home />)
  await fireEvent.press(await screen.findByRole('button', { name: 'Back to your workout' }))
  expect(router.navigate).toHaveBeenLastCalledWith('/workouts/active')
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
})

it('when nothing came, reads again by itself on coming to the front', async () => {
  server()
  const list = jest.spyOn(client.workoutAPI, 'list').mockRejectedValue(new Error('offline'))
  const listen = jest.spyOn(AppState, 'addEventListener')
  await render(<Home />)
  await screen.findByRole('button', { name: 'Try again' })
  const tell = () => act(async () => { for (const [, cb] of listen.mock.calls) cb('active') })
  // Still nothing: the page stays, and is not asked for over and over.
  const asked = list.mock.calls.length
  await tell()
  expect(list).toHaveBeenCalledTimes(asked + 1)
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  list.mockResolvedValue([])
  await tell()
  await waitFor(() => expect(screen.getByTestId('home-next')).toBeTruthy())
})

// Signed in, or restarted, with a workout still running: the page after it needs the week before it.
it('a workout running: the rest of the week is still kept for the finish page', async () => {
  await mockAsyncStorage.removeItem('lyftr_week')
  useAuthStore.setState({ user: { id: 7 } as never })
  server({ workouts: [trainedOn(todayStr(), 9)] })
  useWorkoutSession.setState({ session: { name: 'Legs', started_at: new Date().toISOString(), tz_offset_minutes: 0, exercises: [{ exercise_id: 3, exercise: { id: 3, name: 'Leg Press' }, notes: '', sets: [{ set_number: 1, completed: true }] }] } as never })
  await home()
  await waitFor(async () => expect(await mockAsyncStorage.getItem('lyftr_week')).toBeTruthy())
  const kept = JSON.parse((await mockAsyncStorage.getItem('lyftr_week'))!) as { days: { day: string; how: string; groups: number[] }[] }
  // Today's saved workout alone: the running one is not in it.
  expect(kept.days.find((d) => d.day === todayStr())).toMatchObject({ how: 'done', groups: [1] })
})

// A target of 0 is none, on the phone and on a server.
const zeros = { calorie_target: 0, protein_target: 0, carb_target: 0, fat_target: 0 }
const noFood = { ...food, total_calories: 0, total_protein: 0, total_carbs: 0, total_fat: 0 }

describe.each(['server', 'phone'] as const)('an account on the %s', (place) => {
  beforeEach(() => useAuthStore.setState({ place }))

  it.each([
    ['calories only', { ...zeros, protein_target: 150 }],
    ['all four', zeros],
  ])('nothing is over or left without a calorie target (%s)', async (_what, targets) => {
    settings(targets)
    server()
    await home()
    expect(screen.getByText('1,640')).toBeTruthy()
    expect(screen.queryByText(/ (over|left)$/)).toBeNull()
  })

  it('four zeros and no food offer to track it', async () => {
    settings(zeros)
    server({ stats: noFood })
    await home()
    expect(screen.getByText('Food')).toBeTruthy()
    expect(screen.queryByText(/ left$/)).toBeNull()
    expect(client.foodAPI.history).toHaveBeenCalled()
  })
})

it.each([['nobody chose it', false, 0], ['saved', true, 1], ['an older server', undefined, 1]] as const)('a 2,000 target, %s: what is left is said %s times', async (_what, targets_chosen, times) => {
  settings({ calorie_target: 2000, protein_target: 150, carb_target: 250, fat_target: 65, targets_chosen })
  server()
  await home()
  expect(screen.queryAllByText('360 left')).toHaveLength(times)
})

it('one weigh-in is no week to say anything of', async () => {
  server()
  jest.spyOn(client.weightAPI, 'list').mockResolvedValue([{ id: 1, weight: 182, logged_at: `${todayStr()}T08:00:00Z`, logged_on: todayStr() }] as never)
  await home()
  expect(screen.queryByText(/a week ago|in 7 days/)).toBeNull()
})

it.each([['server', 0], ['phone', 1]] as const)('the reminder to save a file, on %s: %i times', async (place, times) => {
  useAuthStore.setState({ place })
  server()
  await home()
  expect(screen.queryAllByText('reminder card')).toHaveLength(times)
})

// The card is the last thing on the page, and the bar floats over it until scrolled clear.
it('the page scrolls its last line clear of the floating bar, however tall the bar', async () => {
  useAuthStore.setState({ place: 'phone' })
  server()
  const covered = BAR.largeHeight + 30
  await render(<TabBarInsetContext.Provider value={covered}><Home /></TabBarInsetContext.Provider>)
  await waitFor(() => expect(screen.getByText('reminder card')).toBeTruthy())
  const scroll = screen.getByText('reminder card').parent
  let at: typeof scroll | null = scroll
  while (at && !at.props.contentContainerStyle) at = at.parent
  expect(at!.props.contentContainerStyle.paddingBottom).toBeGreaterThanOrEqual(covered)
})

const weighed = (ago: number, weight: number) => ({ id: ago + 1, weight, logged_at: `${daysAgoStr(ago)}T08:00:00Z`, logged_on: daysAgoStr(ago) })

it('says of the body weight what its own page says, not the server\'s single-day change', async () => {
  server()
  jest.spyOn(client.weightAPI, 'list').mockResolvedValue([weighed(0, 180), weighed(8, 182)] as never)
  jest.spyOn(client.weightAPI, 'stats').mockResolvedValue({ total_entries: 2, change_7d: 0 } as never)
  await home()
  expect(screen.getByText('About 2 lb less than a week ago')).toBeTruthy()
  expect(screen.queryByText('No change in 7 days')).toBeNull()
})

it.each([
  ['the hosted service', { cloudOffered: true, defaultServerUrl: 'https://hosted.test', serverUrl: 'https://hosted.test', demo: false, choice: 'cloud' as const }, 0],
  ['a server of their own', { cloudOffered: false, defaultServerUrl: '', serverUrl: 'https://mine.test', demo: false, choice: 'self' as const }, 1],
])('a page that did not load, on %s, offers server settings %#', async (_on, state, times) => {
  const was = useServerStore.getState()
  useServerStore.setState(state)
  server({ workouts: [] })
  jest.spyOn(client.workoutAPI, 'list').mockRejectedValue(new Error('down'))
  await render(<Home />)
  await waitFor(() => expect(screen.getByText("Couldn't load your dashboard")).toBeTruthy())
  expect(screen.queryAllByRole('button', { name: 'Server settings' })).toHaveLength(times)
  useServerStore.setState(was)
})

it.each([[320, false], [390, true]])('at %ipx the words stand beside the figure: %s', async (width, beside) => {
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width, height: 800, scale: 2, fontScale: 1 })
  server()
  await home()
  expect(/\bflex-row\b/.test(screen.getByTestId('home-tower').props.className)).toBe(beside)
})
