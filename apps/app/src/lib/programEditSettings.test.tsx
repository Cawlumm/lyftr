import { act, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { client, useSettingsStore } from './lyftr'
import EditProgram from '../../app/(tabs)/programs/[id]/edit'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true, dismissTo: jest.fn() },
  useLocalSearchParams: () => ({ id: '3' }),
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

const program = {
  id: 3, name: 'PPL', notes: '',
  days: [{
    id: 1, order_index: 0, is_rest_day: false, name: 'Push',
    exercises: [{
      exercise_id: 1, exercise: { id: 1, name: 'Bench Press', muscle_group: 'chest' }, notes: '', rest_seconds: 60, superset_group: null,
      sets: [{ set_number: 1, target_reps: 5, target_weight: 100 }],
    }],
  }],
}

beforeEach(async () => { await i18n.changeLanguage('en') })
afterEach(() => jest.restoreAllMocks())

it('waits for settings, then seeds target weights in the real unit', async () => {
  useSettingsStore.setState({ loaded: false, loadFailed: false, fetch: () => new Promise(() => {}) } as never)
  const get = jest.spyOn(client.programAPI, 'get').mockResolvedValue(program as never)
  await render(<EditProgram />)
  await new Promise((r) => setTimeout(r, 20))
  expect(get).not.toHaveBeenCalled()
  await act(async () => { useSettingsStore.setState({ loaded: true, settings: { ...useSettingsStore.getState().settings, weight_unit: 'kg' } }) })
  await screen.findByText('Bench Press')
  expect(screen.getAllByDisplayValue('45.35929094356398').length).toBeGreaterThan(0)
})

it('does not seed when the settings read failed', async () => {
  useSettingsStore.setState({ loaded: true, loadFailed: true, fetch: () => new Promise(() => {}) } as never)
  const get = jest.spyOn(client.programAPI, 'get').mockResolvedValue(program as never)
  await render(<EditProgram />)
  await screen.findByText("Couldn't load this program")
  expect(get).not.toHaveBeenCalled()
})
