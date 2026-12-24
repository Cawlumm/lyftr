// The food pages for a person whose data is on the phone.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { hasOwnTargets, i18n, todayStr } from '@lyftr/shared'
import { client, useAuthStore, useLogOutbox, useSettingsStore, useUsualFood } from '../../lib/lyftr'
import { AddFood } from './AddFood'
import { FoodDay } from './FoodDay'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true, setParams: jest.fn() },
  useFocusEffect: (run: () => void) => require('react').useEffect(run, [run]),
  useLocalSearchParams: () => ({}),
  Redirect: () => null,
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: View }
})

const oats = { name: 'Oats', meal: 'breakfast' as const, calories: 420, protein: 1, carbs: 2, fat: 3, fiber: 0, servings: 1, serving_size: '1 cup' }
const keep = (over: object = {}) => useUsualFood.setState({ date: todayStr(), usual: [], yesterday: [], own: [], favorites: [], sync: async () => {}, ...over })
const field = () => screen.getByPlaceholderText('Food, brand or calories')

beforeEach(async () => {
  jest.restoreAllMocks()
  useAuthStore.setState({ user: { id: 1 } as any, isAuthenticated: true, place: 'phone' })
  useLogOutbox.setState({ entries: [] })
  await i18n.changeLanguage('en')
  useSettingsStore.setState((s) => ({
    settings: { ...s.settings, calorie_target: 0, protein_target: 0, carb_target: 0, fat_target: 0 }, loaded: true, fetch: async () => {},
  }))
  keep()
  jest.spyOn(client.foodAPI, 'list').mockResolvedValue([])
  jest.spyOn(client.foodAPI, 'log').mockImplementation(async (p: any) => ({ ...p, id: 1 }))
})

it('asks the outside database only when told to, and filters its own foods while typing', async () => {
  keep({ usual: [oats] })
  const search = jest.spyOn(client.foodAPI, 'search').mockResolvedValue([{ name: 'Oat drink', calories: 45, protein: 1, carbs: 7, fat: 1, fiber: 0, serving_size: '100 ml', source: 'off' }])
  await render(<AddFood />)
  await fireEvent.changeText(field(), 'oat')
  await act(() => new Promise((r) => setTimeout(r, 350)))
  expect(search).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Take Oats' })).toBeTruthy()
  expect(screen.queryByText('Nothing found with this name')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Search all foods' }))
  await waitFor(() => expect(screen.getByText('Food data and photos: Open Food Facts')).toBeTruthy())
  expect(search.mock.calls).toEqual([['oat']])
  // Another word: not asked until asked for again, by the keyboard's search key too.
  await fireEvent.changeText(field(), 'oats')
  expect(search).toHaveBeenCalledTimes(1)
  await fireEvent(field(), 'submitEditing')
  await waitFor(() => expect(search).toHaveBeenLastCalledWith('oats'))
})

it('with no network it says so calmly, and the food can still be written down', async () => {
  jest.spyOn(client.foodAPI, 'search').mockRejectedValue({ response: { status: 503, data: { code: 'FOOD_DATABASE_UNREACHABLE' }, phone: true } })
  await render(<AddFood />)
  await fireEvent.changeText(field(), 'bread')
  await fireEvent(field(), 'submitEditing')
  await waitFor(() => expect(screen.getByText('Search needs the internet')).toBeTruthy())
  expect(screen.getByRole('button', { name: 'Write' })).toBeTruthy()
})

it('a packet eaten before is opened without asking', async () => {
  keep({ usual: [{ ...oats, barcode: '40000001' }] })
  const barcode = jest.spyOn(client.foodAPI, 'barcode')
  await render(<AddFood />)
  await fireEvent.changeText(field(), '40000001')
  await fireEvent.press(screen.getByRole('button', { name: /^Look up barcode/ }))
  expect(barcode).not.toHaveBeenCalled()
  expect(screen.getByText('from the barcode', { exact: false })).toBeTruthy()
})

it('takes a number with a comma', async () => {
  await render(<AddFood />)
  await fireEvent.changeText(field(), '350,5')
  await fireEvent.press(screen.getByRole('button', { name: /^Add 35[01] kcal/ }))
  await waitFor(() => expect(client.foodAPI.log).toHaveBeenCalledWith(expect.objectContaining({ calories: 350.5 })))
})

it('with no target nothing is left or over, and one can be set', async () => {
  jest.spyOn(client.foodAPI, 'list').mockResolvedValue([{ ...oats, id: 3, logged_at: new Date().toISOString(), logged_on: todayStr() }])
  await render(<FoodDay />)
  await waitFor(() => expect(screen.getByText('kcal eaten')).toBeTruthy())
  expect(screen.queryByText(/kcal (left|over)/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Set your targets' })).toBeTruthy()
  await fireEvent.press(screen.getByTestId('day-figure'))
  expect(screen.getByLabelText('Protein, 1 g')).toBeTruthy()
  expect(screen.queryByText(/of 0/)).toBeNull()
})

it('four zeros are no targets of one’s own', () => {
  expect(hasOwnTargets(useSettingsStore.getState().settings)).toBe(false)
  expect(hasOwnTargets({ ...useSettingsStore.getState().settings, protein_target: 120 })).toBe(true)
})
