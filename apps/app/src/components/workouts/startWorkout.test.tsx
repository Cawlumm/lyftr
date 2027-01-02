import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import type { Program, ProgramDay } from '@lyftr/shared'
import { client, useWorkoutSession } from '../../lib/lyftr'
import StartWorkout from '../../../app/(tabs)/workouts/start'

const mockRouter = { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, router: new Proxy({}, { get: (_, k) => mockRouter[k as keyof typeof mockRouter] }) }))
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

const exercise = (id: number, sets: number) => ({
  exercise_id: id, notes: '', rest_seconds: 90,
  exercise: { id, name: `Lift ${id}`, muscle_group: 'chest', secondary_muscles: [], category: 'strength', equipment: 'barbell', description: '', instructions: ['Lift.'] },
  sets: Array.from({ length: sets }, (_, i) => ({ set_number: i + 1, target_reps: 8, target_weight: 100 })),
})
const day = (id: number, name: string, sets: number[]): ProgramDay =>
  ({ id, name, order_index: id, is_rest_day: sets.length === 0, exercises: sets.map((n, i) => exercise(id * 10 + i, n)) }) as unknown as ProgramDay
const program = (id: number, name: string, days: ProgramDay[], current = 0) => ({ id, name, days, current_day_index: current }) as unknown as Program
const LONG = 'Hotel gym dumbbell only full body circuit for travel weeks'

const list = (rows: Program[]) => jest.spyOn(client.programAPI, 'list').mockResolvedValue(rows)
const rows = () => screen.getAllByTestId('bar-row').map((r) => r.props.accessibilityLabel)

beforeEach(() => { mockRouter.push.mockReset(); mockRouter.navigate.mockReset() })
afterEach(() => { useWorkoutSession.getState().cancelSession(); jest.restoreAllMocks() })

it('lists the days from the next one round, without the rest days, then other programs', async () => {
  list([
    program(2, LONG, [day(9, 'Whole body', [4])]),
    program(1, 'Push Pull Legs', [day(1, 'Push', [3, 3]), day(2, 'Pull', [3]), day(3, '', []), day(4, 'Legs', [4, 1])], 1),
  ])
  await render(<StartWorkout />)
  await screen.findByText('Whole body')
  // The program whose day is due is the first the server lists.
  expect(rows()).toEqual([
    'Whole body, Next, 1 exercise, 4 sets',
    'Push, 2 exercises, 6 sets', 'Pull, 1 exercise, 3 sets', 'Legs, 2 exercises, 5 sets',
  ])
  expect(screen.getByText(LONG).props.numberOfLines).toBeUndefined()
})

it('begins with the day that is due and starts it', async () => {
  list([program(1, 'Push Pull Legs', [day(1, 'Push', [3]), day(2, 'Pull', [3]), day(3, '', []), day(4, 'Legs', [4])], 3)])
  await render(<StartWorkout />)
  await screen.findByText('Next')
  expect(rows()).toEqual(['Legs, Next, 1 exercise, 4 sets', 'Push, 1 exercise, 3 sets', 'Pull, 1 exercise, 3 sets'])
  await fireEvent.press(screen.getByText('Legs'))
  expect(useWorkoutSession.getState().session?.name).toBe('Legs')
  expect(mockRouter.push).toHaveBeenCalledWith('/workouts/active')
})

it('offers a program without days as the way to it', async () => {
  list([program(5, 'New one', [])])
  await render(<StartWorkout />)
  await fireEvent.press(await screen.findByText('Add days to New one'))
  expect(mockRouter.push).toHaveBeenCalledWith('/programs/5')
})

it('with no program there is an empty workout, and the way to a program', async () => {
  list([])
  await render(<StartWorkout />)
  expect(await screen.findByText('Create your first program')).toBeTruthy()
  await fireEvent.press(screen.getByText('Empty workout'))
  expect(useWorkoutSession.getState().session?.exercises).toEqual([])
})

it('a failed list says so, keeps the empty workout and can be asked again', async () => {
  const asked = jest.spyOn(client.programAPI, 'list').mockRejectedValueOnce(new Error('no')).mockResolvedValue([program(1, 'P', [day(1, 'Push', [3])])])
  await render(<StartWorkout />)
  const again = await screen.findByText('Try again')
  expect(screen.getByText('Empty workout')).toBeTruthy()
  expect(screen.queryByText('Create your first program')).toBeNull()
  await fireEvent.press(again)
  await waitFor(() => expect(rows()).toHaveLength(1))
  expect(asked).toHaveBeenCalledTimes(2)
})
