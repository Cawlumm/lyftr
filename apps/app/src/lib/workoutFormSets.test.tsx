import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { client, useSettingsStore } from './lyftr'
import EditWorkout from '../../app/(tabs)/workouts/[id]/edit'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true, dismissTo: jest.fn() },
  useLocalSearchParams: () => ({ id: '7' }),
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

beforeEach(async () => {
  await i18n.changeLanguage('en')
  useSettingsStore.setState({ loaded: true, loadFailed: false })
})
afterEach(() => jest.restoreAllMocks())

const workout = (sets: object[], trackingType: string) => ({
  id: 7, name: 'Run', notes: '', duration: 3600, started_at: '2026-04-25T10:00:00Z', tz_offset_minutes: 0,
  exercises: [{
    exercise_id: 1, exercise: { id: 1, name: 'Running', muscle_group: 'quadriceps', tracking_type: trackingType },
    notes: '', rest_seconds: 60, superset_group: null, sets,
  }],
})

it('edit keeps duration and distance through a save', async () => {
  jest.spyOn(client.workoutAPI, 'get').mockResolvedValue(workout([
    { set_number: 1, reps: 0, weight: 0, duration: 1500, distance: 5200 },
    { set_number: 2, reps: 5, weight: 100, duration: 30, is_warmup: true },
  ], 'distance_time') as never)
  const update = jest.spyOn(client.workoutAPI, 'update').mockResolvedValue({} as never)
  await render(<EditWorkout />)
  await screen.findByText('Running')
  expect(screen.getAllByLabelText('Set time')[0].props.value).toBe('25:00')
  expect(screen.getAllByLabelText('Set distance')[0].props.value).toBe('3.23')
  await fireEvent.press(screen.getByText('Save Changes'))
  await waitFor(() => expect(update).toHaveBeenCalled())
  const sets = (update.mock.calls[0][1] as { exercises: { sets: Record<string, unknown>[] }[] }).exercises[0].sets
  expect(sets[0]).toMatchObject({ duration: 1500, distance: 5200, reps: 0 })
  expect(sets[1]).toMatchObject({ duration: 30, is_warmup: true, reps: 5 })
})

it('edit shows a changed time and saves it as seconds', async () => {
  jest.spyOn(client.workoutAPI, 'get').mockResolvedValue(workout([{ set_number: 1, reps: 0, weight: 0, duration: 60 }], 'time') as never)
  const update = jest.spyOn(client.workoutAPI, 'update').mockResolvedValue({} as never)
  await render(<EditWorkout />)
  await screen.findByText('Running')
  await fireEvent.changeText(screen.getByLabelText('Set time'), '230')
  await fireEvent.press(screen.getByText('Save Changes'))
  await waitFor(() => expect(update).toHaveBeenCalled())
  expect((update.mock.calls[0][1] as { exercises: { sets: { duration: number }[] }[] }).exercises[0].sets[0].duration).toBe(150)
})

it('edit waits for settings, so a kg user is not seeded with the lb default', async () => {
  useSettingsStore.setState({ loaded: false, loadFailed: false, settings: { ...useSettingsStore.getState().settings, weight_unit: 'lbs' } })
  const get = jest.spyOn(client.workoutAPI, 'get').mockResolvedValue(workout([{ set_number: 1, reps: 5, weight: 100 }], 'weight_reps') as never)
  jest.spyOn(client.userAPI, 'getSettings').mockImplementation(() => new Promise(() => {}))
  await render(<EditWorkout />)
  await new Promise((r) => setTimeout(r, 20))
  expect(get).not.toHaveBeenCalled()
  await act(async () => { useSettingsStore.setState({ loaded: true, settings: { ...useSettingsStore.getState().settings, weight_unit: 'kg' } }) })
  await screen.findByText('Running')
  expect(screen.getAllByLabelText(/weight/i)[0].props.value).toBe('45.4')
})

it('edit with a failed settings read shows the load error and seeds nothing', async () => {
  useSettingsStore.setState({ loaded: true, loadFailed: true })
  const get = jest.spyOn(client.workoutAPI, 'get').mockResolvedValue(workout([{ set_number: 1, reps: 5, weight: 100 }], 'weight_reps') as never)
  await render(<EditWorkout />)
  await screen.findByText("Couldn't load this workout")
  expect(get).not.toHaveBeenCalled()
})

it('retrying a failed settings read shows the loader, then seeds in the real unit', async () => {
  let finish: () => void = () => {}
  const fetch = jest.fn(() => new Promise<void>((resolve) => {
    finish = () => { useSettingsStore.setState({ loaded: true, loadFailed: false, settings: { ...useSettingsStore.getState().settings, weight_unit: 'kg' } }); resolve() }
  }))
  useSettingsStore.setState({ loaded: true, loadFailed: true, fetch } as never)
  jest.spyOn(client.workoutAPI, 'get').mockResolvedValue(workout([{ set_number: 1, reps: 5, weight: 100 }], 'weight_reps') as never)
  await render(<EditWorkout />)
  await fireEvent.press(await screen.findByText('Try again'))
  expect(screen.queryByText("Couldn't load this workout")).toBeNull()
  expect(screen.queryByText('Running')).toBeNull()
  await act(async () => { finish() })
  await screen.findByText('Running')
  expect(screen.getAllByLabelText(/weight/i)[0].props.value).toBe('45.4')
})

// The half-width duration stepper has about 23px for its number at 320, so "125" read "25".
const pairRow = () => {
  let n = screen.getByLabelText('Duration in minutes').parent
  while (n && !String(n.props.className ?? '').includes('gap-3')) n = n.parent
  return String(n?.props.className)
}

it.each([[320, false], [390, true]])('edit at %ipx: Date and Duration share a row only when it is wide enough (%s)', async (width, shared) => {
  const dims = jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width, height: 800, scale: 1, fontScale: 1 })
  jest.spyOn(client.workoutAPI, 'get').mockResolvedValue(workout([{ set_number: 1, reps: 5, weight: 100 }], 'weight_reps') as never)
  await render(<EditWorkout />)
  await screen.findByText('Running')
  expect(pairRow().includes('flex-row')).toBe(shared)
  dims.mockRestore()
})
