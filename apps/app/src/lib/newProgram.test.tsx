import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { client, useAuthStore, useSettingsStore } from './lyftr'
import { NewProgram } from '../components/program/NewProgram'
import { LogPast } from '../components/workouts/LogPast'

const mockRouter = { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }
jest.mock('expo-router', () => ({ get router() { return mockRouter }, usePathname: () => '/programs/new' }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

const bench = { id: 1, name: 'Bench Press', muscle_group: 'chest', tracking_type: 'weight_reps' }
const sets = [{ id: 1, set_number: 1, target_reps: 8, target_weight: 185 }]
const program = { id: 3, name: 'PPL', notes: '', current_day_index: 0, days: [{ id: 1, order_index: 0, is_rest_day: false, name: 'Push', exercises: [{ id: 11, exercise_id: 1, exercise: bench, rest_seconds: 120, sets }] }] }
const workout = { id: 9, name: 'Legs', started_at: '2026-04-25T10:00:00Z', tz_offset_minutes: 0, duration: 60, exercises: [{ exercise_id: 1, exercise: bench, rest_seconds: 60, sets: [{ set_number: 1, reps: 10, weight: 45, is_warmup: true }, { set_number: 2, reps: 5, weight: 225 }] }] }

beforeEach(async () => {
  await i18n.changeLanguage('en')
  await mockAsyncStorage.clear()
  useAuthStore.setState({ user: { id: 1 } as never })
  useSettingsStore.setState({ loaded: true, loadFailed: false, fetch: async () => {}, settings: { ...useSettingsStore.getState().settings, weight_unit: 'lbs', goal: 'get_stronger', days_per_week: 4, experience: 'some', equipment: ['barbell'] } } as never)
  jest.spyOn(client.programAPI, 'list').mockResolvedValue([program] as never)
  jest.spyOn(client.workoutAPI, 'list').mockResolvedValue([workout] as never)
})
afterEach(() => { jest.restoreAllMocks(); jest.clearAllMocks() })

const press = async (name: string | RegExp) => {
  await act(async () => { fireEvent.press(screen.getByRole('button', { name })) })
}

it('starts empty with one day and opens on the program', async () => {
  const create = jest.spyOn(client.programAPI, 'create').mockResolvedValue({ id: 40 } as never)
  await render(<NewProgram />)
  await press(/^Start empty/)
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Program 2', days: [expect.objectContaining({ is_rest_day: false, exercises: [] })] }))
  expect(mockRouter.replace).toHaveBeenCalledWith('/programs/40')
})

it('asks for the made plan again under the same id after a lost answer, so there is one', async () => {
  const starter = jest.spyOn(client.programAPI, 'createStarter').mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ id: 41 } as never)
  const first = await render(<NewProgram />)
  await press(/^Make one for me/)
  await press('Make my program')
  // Left and come back, as after closing the app.
  await first.unmount()
  await render(<NewProgram />)
  await press(/^Make one for me/)
  await press('Make my program')
  expect(starter).toHaveBeenCalledTimes(2)
  expect(starter.mock.calls[0][0]).toMatchObject({ goal: 'get_stronger', days_per_week: 4, experience: 'some', equipment: ['barbell'] })
  expect(starter.mock.calls[1][0].client_id).toBe(starter.mock.calls[0][0].client_id)
  expect(mockRouter.replace).toHaveBeenCalledWith('/programs/41')
})

it('the gear can be another one than at the start, and is kept', async () => {
  const starter = jest.spyOn(client.programAPI, 'createStarter').mockResolvedValue({ id: 43 } as never)
  const save = jest.spyOn(client.userAPI, 'updateSettings').mockResolvedValue({} as never)
  await render(<NewProgram />)
  await press(/^Make one for me/)
  await fireEvent.press(screen.getByText('Dumbbells'))
  await press('Make my program')
  expect(starter.mock.calls[0][0]).toMatchObject({ equipment: ['body-only', 'dumbbell'] })
  expect(save).toHaveBeenCalledWith({ equipment: ['body-only', 'dumbbell'] })
})

it('keeps what was answered, so a new lifter is shown each exercise first', async () => {
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, goal: '', days_per_week: 0, experience: '' } }) as never)
  jest.spyOn(client.programAPI, 'createStarter').mockResolvedValue({ id: 9 } as never)
  const save = jest.spyOn(client.userAPI, 'updateSettings').mockResolvedValue({} as never)
  await render(<NewProgram />)
  await press(/^Make one for me/)
  await fireEvent.press(screen.getByText('New to it'))
  await press('Make my program')
  expect(save).toHaveBeenCalledWith({ goal: 'stay_consistent', experience: 'new', days_per_week: 3 })
  expect(useSettingsStore.getState().settings.experience).toBe('new')
})

it('copies one of mine, without the ids of the old days', async () => {
  const create = jest.spyOn(client.programAPI, 'create').mockResolvedValue({ id: 42 } as never)
  await render(<NewProgram />)
  await press(/^Copy one of mine/)
  await press('PPL')
  const sent = create.mock.calls[0][0]
  expect(sent).toMatchObject({ name: 'PPL copy', days: [{ name: 'Push', exercises: [{ exercise_id: 1, sets: [{ target_weight: 185 }] }] }] })
  expect(sent.days[0].id).toBeUndefined()
})

it('makes a day of a workout from its working sets', async () => {
  jest.spyOn(client.workoutAPI, 'get').mockResolvedValue(workout as never)
  const create = jest.spyOn(client.programAPI, 'create').mockResolvedValue({ id: 43 } as never)
  await render(<NewProgram />)
  await press(/^From a workout I did/)
  await press(/^Legs/)
  expect(create.mock.calls[0][0]).toMatchObject({ name: 'Legs', days: [{ exercises: [{ sets: [{ target_reps: 5, target_weight: 225 }] }] }] })
  expect(create.mock.calls[0][0].days[0].exercises[0].sets).toHaveLength(1)
})

it('logs a past workout from the planned day in one tap, in pounds, and opens it', async () => {
  const create = jest.spyOn(client.workoutAPI, 'create').mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ id: 50 } as never)
  await render(<LogPast />)
  await press(/^Push, as planned/)
  await press(/^Push, as planned/)
  const [first, again] = create.mock.calls.map((c) => c[0])
  // The same pick after a lost answer carries the same id.
  expect(again.client_id).toBe(first.client_id)
  expect(again).toMatchObject({ name: 'Push', duration: 2700, exercises: [{ exercise_id: 1, sets: [{ reps: 8, weight: 185 }] }] })
  expect(mockRouter.replace).toHaveBeenCalledWith('/workouts/50')
})

it('a past workout changed after a lost answer is sent under a new id', async () => {
  const create = jest.spyOn(client.workoutAPI, 'create').mockRejectedValue(new Error('offline'))
  await render(<LogPast />)
  await press(/^Push, as planned/)
  await press('Increase Duration')
  await press(/^Push, as planned/)
  const [first, again] = create.mock.calls.map((c) => c[0])
  expect(again.duration).not.toBe(first.duration)
  expect(again.client_id).not.toBe(first.client_id)
})

it('logs a past workout as last time, without its warm-ups', async () => {
  const create = jest.spyOn(client.workoutAPI, 'create').mockResolvedValue({ id: 51 } as never)
  await render(<LogPast />)
  await press(/Legs, as last time/)
  expect(create.mock.calls[0][0].exercises[0].sets).toEqual([expect.objectContaining({ reps: 5, weight: 225 })])
})
