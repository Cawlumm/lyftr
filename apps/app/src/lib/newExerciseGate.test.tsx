// Seven own exercises are free where Pro is sold; only an eighth is stopped, and never in a workout by a page.
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { client } from './lyftr'
import { useMyExercises } from '../hooks/useMyExercises'
import { ExerciseBrowser } from '../components/workouts/ExerciseBrowser'
import { ExercisePicker } from '../components/workouts/ExercisePicker'
import { mayMakeNewExercise } from '../shop'
import { setTrySettings, TRY_LIMITS } from '../shop/trySettings'
import { freeAccount, UNLIMITED } from '../testing/freeAccount'

const mockRouter = { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), setParams: jest.fn(), canGoBack: () => true }
jest.mock('expo-router', () => ({
  get router() { return mockRouter }, usePathname: () => '/workouts/exercises', useFocusEffect: () => {},
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))
jest.mock('../hooks/useMyExercises', () => ({ MAX_CUSTOM_EXERCISES: 500, useMyExercises: jest.fn() }))

const mine = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `Mine ${i + 1}`, muscle_group: 'chest', secondary_muscles: [], category: 'strength', equipment: 'barbell', description: '', is_custom: true }))
const has = (n: number) => {
  (useMyExercises as jest.Mock).mockReturnValue({ supported: true, items: mine(Math.min(n, 7)), failed: false, reload: jest.fn() })
  jest.spyOn(client.exerciseAPI, 'list').mockImplementation((async (p?: { mine?: boolean }) => (p?.mine ? mine(n) : [])) as never)
}

beforeEach(async () => {
  jest.restoreAllMocks()
  jest.clearAllMocks()
  await mockAsyncStorage.clear()
  await i18n.changeLanguage('en')
  await freeAccount()
})
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)) })
const create = expect.objectContaining({ pathname: '/workouts/exercise/new' })

it.each([[0, true], [6, true], [7, false], [20, false]])('with %i of their own, one more: %s', async (n, may) => {
  has(n)
  expect(await mayMakeNewExercise()).toBe(may)
})

it('an account from before the limit has none, nor one whose exercises could not be read', async () => {
  has(20)
  await setTrySettings({ limits: null })
  expect(await mayMakeNewExercise()).toBe(true)
  await setTrySettings({ limits: TRY_LIMITS })
  jest.spyOn(client.exerciseAPI, 'list').mockRejectedValue(new Error('offline'))
  expect(await mayMakeNewExercise()).toBe(true)
})

it.each([[5, create, '5 of 7 free exercises used. Pro has no limit.'], [20, '/pro?from=exercises', 'All 7 free exercises used. Pro has no limit.']])('the list counts %i, and its plus leads on', async (n, to, says) => {
  has(n)
  await render(<ExerciseBrowser />)
  await settle()
  expect(screen.getByRole('button', { name: says })).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Create exercise' }))
  await settle()
  expect(mockRouter.push).toHaveBeenCalledWith(to)
})

it.each(UNLIMITED)('no count and no stop with %s', async (_name, arrange) => {
  has(20)
  await act(async () => { await arrange() })
  await render(<ExerciseBrowser />)
  await settle()
  expect(screen.queryByText(/free exercises used/)).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Create exercise' }))
  await settle()
  expect(mockRouter.push).toHaveBeenCalledWith(create)
})

it.each([[true], [false]])('from a picker, a workout running: %s', async (duringWorkout) => {
  has(7)
  const close = jest.fn()
  await render(<ExercisePicker selectedIds={[]} onSelect={jest.fn()} onClose={close} duringWorkout={duringWorkout} />)
  await settle()
  await fireEvent.changeText(screen.getByPlaceholderText('Search exercises…'), 'Sled')
  await fireEvent.press(screen.getByLabelText('Create a custom exercise named Sled'))
  await settle()
  if (duringWorkout) {
    expect(screen.getByText(/^Your 7 free exercises are all used/)).toBeTruthy()
    expect(close).not.toHaveBeenCalled()
    expect(mockRouter.push).not.toHaveBeenCalled()
  } else {
    expect(close).toHaveBeenCalled()
    expect(mockRouter.push).toHaveBeenCalledWith('/pro?from=exercises')
  }
})
