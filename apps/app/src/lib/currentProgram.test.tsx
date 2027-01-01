import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n, nextPlannedDay, type LyftrClient, type Program } from '@lyftr/shared'
import { client, useAuthStore, useSettingsStore, useWorkoutSession } from './lyftr'
import { currentProgram, forgetCurrentProgram, keepCurrent, listCurrentFirst, makeCurrent, newIsCurrent, useProgramChoice } from './currentProgram'
import { startProgramDay } from './startProgramDay'
import { ProgramPage } from '../components/program/ProgramPage'

const mockRouter = { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }
jest.mock('expo-router', () => ({
  get router() { return mockRouter },
  useFocusEffect: (effect: () => void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('react').useEffect(effect, [effect])
  },
  usePathname: () => '/programs/3',
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

const bench = { id: 1, name: 'Bench Press', muscle_group: 'chest', tracking_type: 'weight_reps' }
const program = (id: number, name: string, days: string[], uid?: string) => ({
  id, name, uid, notes: '', created_at: `2026-04-${10 + id}T10:00:00Z`, current_day_index: 0, done_day_ids: [],
  days: days.map((day, i) => ({ id: id * 10 + i, order_index: i, is_rest_day: false, name: day, exercises: [{ id: id * 100 + i, exercise_id: 1, exercise: bench, rest_seconds: 90, sets: [{ id: 1, set_number: 1, target_reps: 8, target_weight: 100 }] }] })),
}) as unknown as Program

// A server's answers: newest first, whatever was chosen.
let held: Program[]
let owner: string
const list = () => client.programAPI.list({ limit: 100 })
const next = async () => nextPlannedDay(await list(), [])?.program.name

beforeEach(async () => {
  await i18n.changeLanguage('en')
  held = [program(3, 'Mine', ['Push', 'Pull'])]
  owner = '1@home'
  await forgetCurrentProgram()
  useAuthStore.setState({ user: { id: 1 } as never })
  useWorkoutSession.setState({ session: null })
  useSettingsStore.setState({ loaded: true, loadFailed: false, fetch: async () => {} } as never)
  client.programAPI.list = async () => [...held].sort((a, b) => b.id - a.id)
  client.programAPI.create = async (body) => {
    const made = program(Math.max(...held.map((p) => p.id)) + 1, body.name, ['Push', 'Pull'])
    held.push(made)
    return made
  }
  client.programAPI.get = async (id) => held.find((p) => p.id === id)!
  listCurrentFirst(client as LyftrClient, () => owner)
})
afterEach(() => { jest.clearAllMocks() })

const pressText = (text: string) => act(async () => { fireEvent.press(screen.getByText(text)) })

it('a copy leaves the current program alone, and can be made the current one', async () => {
  await render(<ProgramPage id={3} />)
  await screen.findByText('Mine')
  await act(async () => { fireEvent.press(screen.getByLabelText('Program options')) })
  await pressText('Make a copy')
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/programs/4'))
  expect(await next()).toBe('Mine')

  await screen.unmount()
  await render(<ProgramPage id={4} />)
  expect(await screen.findByText('You are following Mine.')).toBeTruthy()
  await pressText('Make this my program')
  expect(screen.queryByText('Make this my program')).toBeNull()
  expect(await next()).toBe('Mine copy')
})

it('a new program that is no copy takes over; one with nothing in it, or deleted, gives way to the last choice', async () => {
  await keepCurrent(client)
  held.push(program(4, 'Copy', ['A']), program(5, 'Empty', []))
  await newIsCurrent({ id: 5 })
  expect(await next()).toBe('Mine')
  held[2] = program(5, 'Filled', ['A'])
  expect(await next()).toBe('Filled')
  held.pop()
  expect(await next()).toBe('Mine')
})

it('holds for the same program on an account, and for nobody else by number', async () => {
  held = [program(3, 'Mine', ['A'], 'u3'), program(4, 'Copy', ['A'], 'u4')]
  await makeCurrent({ id: 3, uid: 'u3' })
  owner = '7@cloud'
  held = [program(3, 'Copy', ['A'], 'u4'), program(2, 'Mine', ['A'], 'u3')]
  expect(await next()).toBe('Mine')
  held = [program(3, 'Theirs', ['A']), program(4, 'Newer', ['A'])]
  expect(await next()).toBe('Newer')
})

it('is still known after the app was closed', async () => {
  held.push(program(4, 'Copy', ['A']))
  await makeCurrent({ id: 3 })
  expect(JSON.parse((await mockAsyncStorage.getItem('lyftr_current_program'))!)).toEqual([{ owner: '1@home', id: 3 }])
})

it('after a workout of another program, what comes next is what Home says', async () => {
  held.push(program(4, 'Copy', ['Legs', 'Arms']))
  await makeCurrent({ id: 3 })
  await list()
  expect(currentProgram()?.name).toBe('Mine')
  startProgramDay(held[1], held[1].days[0])
  expect(useWorkoutSession.getState().session?.plan).toMatchObject({ day_name: 'Legs', next_day_name: 'Push', next_day_number: 1 })
  useWorkoutSession.setState({ session: null })
  startProgramDay(held[0], held[0].days[0])
  expect(useWorkoutSession.getState().session?.plan).toMatchObject({ next_day_name: 'Pull' })
  expect(useProgramChoice.getState().chosen).toHaveLength(1)
})
