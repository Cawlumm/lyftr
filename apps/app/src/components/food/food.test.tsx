import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { router } from 'expo-router'
import { i18n, todayStr } from '@lyftr/shared'
import { client, useAuthStore, useLogOutbox, useSettingsStore, useUsualFood } from '../../lib/lyftr'
import { addFoods, useFoodNotice } from '../../lib/addFood'
import { AddFood } from './AddFood'
import { FoodOverTime } from './FoodOverTime'
import { FoodDay } from './FoodDay'
import { TargetsSheet } from './TargetsSheet'

let mockParams: Record<string, string> = {}
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true, setParams: jest.fn() },
  useFocusEffect: (run: () => void) => require('react').useEffect(run, [run]),
  useLocalSearchParams: () => mockParams,
  Redirect: () => null,
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: View }
})

const food = (name: string, calories: number, meal = 'breakfast') =>
  ({ name, meal: meal as 'breakfast', calories, protein: 1, carbs: 2, fat: 3, fiber: 0, servings: 1, serving_size: '1 cup' })
const meal = () => { const h = new Date().getHours(); return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 21 ? 'dinner' : 'snacks' }

const keep = (over: object = {}) => useUsualFood.setState({ date: todayStr(), usual: [], yesterday: [], own: [], favorites: [], sync: async () => {}, ...over })

beforeEach(async () => {
  jest.restoreAllMocks()
  jest.clearAllMocks()
  mockParams = {}
  useAuthStore.setState({ user: { id: 7 } as any, isAuthenticated: true })
  useLogOutbox.setState({ entries: [] })
  await i18n.changeLanguage('en')
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, calorie_target: 2000, protein_target: 160 }, loaded: true, fetch: async () => {} }))
  useFoodNotice.getState().clear()
  keep()
  jest.spyOn(client.foodAPI, 'list').mockResolvedValue([])
  jest.spyOn(client.foodAPI, 'log').mockImplementation(async (p: any) => ({ ...p, id: 1 }))
})

it('two foods on the tray, one button that says how much', async () => {
  keep({ usual: [food('Oats', 420), food('Coffee', 60)] })
  await render(<AddFood />)
  await fireEvent.press(screen.getByRole('button', { name: 'Take Oats' }))
  await fireEvent.press(screen.getByRole('button', { name: 'Take Coffee' }))
  expect(client.foodAPI.log).not.toHaveBeenCalled()
  await fireEvent.press(screen.getByRole('button', { name: 'Add 2, 480 kcal' }))
  await waitFor(() => expect(router.back).toHaveBeenCalled())
  expect(client.foodAPI.log).toHaveBeenCalledTimes(2)
})

it('a typed number is added in one tap', async () => {
  await render(<AddFood />)
  await fireEvent.changeText(screen.getByPlaceholderText('Food, brand or calories'), '350')
  await fireEvent.press(screen.getByRole('button', { name: /Add 350 kcal/ }))
  await waitFor(() => expect(client.foodAPI.log).toHaveBeenCalledWith(expect.objectContaining({ calories: 350, servings: 1 })))
})

it('a meal as yesterday, in one tap', async () => {
  keep({ yesterday: [food('Oats', 420, meal()), food('Coffee', 60, meal())] })
  await render(<FoodDay />)
  await waitFor(() => expect(screen.getByText('2,000')).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: /like yesterday/ }))
  await waitFor(() => expect(client.foodAPI.log).toHaveBeenCalledTimes(2))
  expect(useFoodNotice.getState().notice).toMatchObject({ kind: 'added', count: 2 })
})

it('over the target is a word', async () => {
  jest.spyOn(client.foodAPI, 'list').mockResolvedValue([{ ...food('Cake', 2120), id: 3, logged_at: new Date().toISOString(), logged_on: todayStr() }])
  await render(<FoodDay />)
  await waitFor(() => expect(screen.getByText('kcal over 2,000')).toBeTruthy())
  expect(screen.getByText('120')).toBeTruthy()
  await act(async () => {})
})

it('Undo reads the day again, whichever page added the food', async () => {
  jest.spyOn(client.foodAPI, 'delete').mockResolvedValue({} as any)
  await addFoods([food('Toast', 160)], { meal: 'lunch', day: todayStr() })
  await render(<FoodDay />)
  await waitFor(() => expect(client.foodAPI.list).toHaveBeenCalled())
  const reads = jest.mocked(client.foodAPI.list).mock.calls.length
  await fireEvent.press(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(() => expect(client.foodAPI.delete).toHaveBeenCalledWith(1))
  await waitFor(() => expect(jest.mocked(client.foodAPI.list).mock.calls.length).toBeGreaterThan(reads))
  await act(async () => {})
})

it('over time: a day with nothing written says so, and a tap names the day', async () => {
  jest.spyOn(client.foodAPI, 'history').mockResolvedValue([{ date: todayStr(), calories: 640, protein: 40, carbs: 80, fat: 10 }])
  await render(<FoodOverTime />)
  await waitFor(() => expect(screen.getByRole('heading', { name: '640 kcal a day' })).toBeTruthy())
  const gaps = screen.getAllByRole('button', { name: /nothing written down/ })
  expect(gaps).toHaveLength(13)
  expect(screen.getByLabelText('Protein, 40 g, of 160 g')).toBeTruthy()
  await fireEvent.press(gaps[0])
  expect(screen.getByText(/^Nothing written down on /)).toBeTruthy()
})

it('over time: one that did not come can be tried again', async () => {
  const history = jest.spyOn(client.foodAPI, 'history').mockRejectedValueOnce(new Error('offline')).mockResolvedValue([])
  await render(<FoodOverTime />)
  await waitFor(() => expect(screen.getByText("Couldn't load your food over time")).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: /try again/i }))
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Nothing written down yet' })).toBeTruthy())
  expect(history).toHaveBeenCalledTimes(2)
})

it('a product nobody entered figures for comes last and says so', async () => {
  jest.spyOn(client.foodAPI, 'search').mockResolvedValue([
    { name: 'Oats blank', calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, serving_size: '100 g', source: 'off', no_numbers: true },
    { name: 'Oats water', calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, serving_size: '100 ml', source: 'off' },
  ])
  await render(<AddFood />)
  await fireEvent.changeText(screen.getByPlaceholderText('Food, brand or calories'), 'oats')
  await waitFor(() => expect(screen.getByText('100 g, no numbers')).toBeTruthy())
  expect(screen.getByText('100 ml, 0 kcal')).toBeTruthy()
  expect(screen.getAllByTestId('food-result').map((r) => r.props.accessibilityLabel.split(',')[0])).toEqual(['Oats water', 'Oats blank'])
})

it('a product with no numbers: the plus opens "write it down" with its name, and nothing is added', async () => {
  jest.spyOn(client.foodAPI, 'search').mockResolvedValue([
    { name: 'Oats blank', calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, serving_size: '100 g', source: 'off', no_numbers: true },
  ])
  await render(<AddFood />)
  await fireEvent.changeText(screen.getByPlaceholderText('Food, brand or calories'), 'oats')
  await waitFor(() => expect(screen.getByText('100 g, no numbers')).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: 'Take Oats blank' }))
  expect(screen.getByText('Your own food')).toBeTruthy()
  expect(screen.getByDisplayValue('Oats blank')).toBeTruthy()
  expect(client.foodAPI.log).not.toHaveBeenCalled()
})

it('targets: nothing to change over a failed read, and every way out saves', async () => {
  const update = jest.fn(async () => {})
  useSettingsStore.setState({ update, loadFailed: true })
  const closed = jest.fn()
  const view = await render(<TargetsSheet open onClose={closed} />)
  expect(screen.queryByRole('button', { name: 'Increase Calories' })).toBeNull()
  await view.unmount()
  useSettingsStore.setState({ loadFailed: false })
  await render(<TargetsSheet open onClose={closed} />)
  await fireEvent.press(screen.getByRole('button', { name: 'Increase Calories' }))
  // Android's back and a swipe end here, as the backdrop does.
  await fireEvent(screen.getByTestId('sheet-grabber', { includeHiddenElements: true }), 'requestClose')
  await waitFor(() => expect(update).toHaveBeenCalledWith({ calorie_target: 2050 }))
})
