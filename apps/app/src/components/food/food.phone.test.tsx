// The food pages for a person whose data is on the phone.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n, todayStr } from '@lyftr/shared'
import { client, useAuthStore, useLogOutbox, useSettingsStore, useUsualFood } from '../../lib/lyftr'
import { AddFood } from './AddFood'
import { FoodOverTime } from './FoodOverTime'
import { TargetsSheet } from './TargetsSheet'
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

// The bowls say what they were given.
let mockScan = false
jest.mock('../nutrition/BarcodeScannerLoader', () => {
  const { Text } = require('react-native')
  return { get cameraAvailable() { return mockScan }, BarcodeScanner: ({ onType }: { onType: () => void }) => <Text onPress={onType}>scanner: type</Text> }
})
jest.mock('./DayBowl', () => {
  const { Text } = require('react-native')
  return { DayBowl: (p: { eaten: number; target: number }) => <Text>{`bowl ${p.eaten} of ${p.target}`}</Text> }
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
  expect(screen.getByRole('button', { name: 'Create' })).toBeTruthy()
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
  expect(screen.queryByText(/of 0 g/)).toBeNull()
})


it('after a failed search the button to try again is back', async () => {
  const search = jest.spyOn(client.foodAPI, 'search').mockRejectedValue({ response: { status: 503, data: {}, phone: true } })
  await render(<AddFood />)
  await fireEvent.changeText(field(), 'bread')
  await fireEvent.press(screen.getByRole('button', { name: 'Search all foods' }))
  await waitFor(() => expect(screen.getByText('Search needs the internet')).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: 'Search all foods' }))
  await waitFor(() => expect(search).toHaveBeenCalledTimes(2))
})

it('targets that could not be read are none, not the usual figures', async () => {
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, calorie_target: 2000, protein_target: 150 }, loadFailed: true }))
  jest.spyOn(client.foodAPI, 'list').mockResolvedValue([{ ...oats, id: 3, logged_at: new Date().toISOString(), logged_on: todayStr() }])
  await render(<FoodDay />)
  await waitFor(() => expect(screen.getByText('kcal eaten')).toBeTruthy())
  expect(screen.queryByText(/to go|kcal left/)).toBeNull()
  useSettingsStore.setState({ loadFailed: false })
})

const takeAway = async () => {
  const update = jest.fn().mockResolvedValue(undefined)
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, calorie_target: 50 }, update, loadFailed: false }))
  await render(<TargetsSheet open onClose={() => {}} />)
  await fireEvent.press(screen.getByRole('button', { name: 'Decrease Calories' }))
  await fireEvent(screen.getByTestId('sheet-grabber', { includeHiddenElements: true }), 'requestClose')
  return update
}

it('a target can be taken away on the phone', async () => {
  const update = await takeAway()
  await waitFor(() => expect(update).toHaveBeenCalledWith({ calorie_target: 0 }))
})

it('and not on a server, whose account keeps it', async () => {
  useAuthStore.setState({ place: 'server' })
  const update = await takeAway()
  expect(update).not.toHaveBeenCalled()
})

it('a server account with 0 has no target either: no 2,000 stands in', async () => {
  useAuthStore.setState({ place: 'server' })
  jest.spyOn(client.foodAPI, 'list').mockResolvedValue([{ ...oats, id: 3, logged_at: new Date().toISOString(), logged_on: todayStr() }])
  await render(<FoodDay />)
  await waitFor(() => expect(screen.getByText('kcal eaten')).toBeTruthy())
  expect(screen.queryByText('1,580')).toBeNull()
})

it('"Type the number instead" lands on an empty number field with a hint, and the number finds the packet', async () => {
  mockScan = true
  const barcode = jest.spyOn(client.foodAPI, 'barcode').mockResolvedValue({ ...oats, barcode: '5901234123457', source: 'off' })
  await render(<AddFood />)
  await fireEvent.changeText(field(), 'muesli')
  await fireEvent.press(screen.getByRole('button', { name: 'Scan barcode' }))
  await fireEvent.press(screen.getByText('scanner: type'))
  const number = screen.getByLabelText('Barcode number')
  expect(number.props).toMatchObject({ value: '', keyboardType: 'number-pad' })
  expect(screen.getByText('Type the number under the bars, 6 to 14 digits.')).toBeTruthy()
  // Half a barcode is not a number of calories.
  await fireEvent.changeText(number, '5901')
  expect(screen.queryByText(/5,901 kcal/)).toBeNull()
  await fireEvent.changeText(number, '5 901234 123457')
  await act(async () => { await fireEvent.press(screen.getByRole('button', { name: /^Look up barcode/ })) })
  expect(barcode).toHaveBeenCalledWith('5901234123457')
  await waitFor(() => expect(screen.queryByLabelText('Barcode number')).toBeNull())
})

it('the twelve digits on the packet find the food scanned as thirteen, and no more than fourteen are taken', async () => {
  mockScan = true
  keep({ usual: [{ ...oats, barcode: '0012345678905' }] })
  const barcode = jest.spyOn(client.foodAPI, 'barcode').mockResolvedValue({ ...oats, source: 'off' })
  await render(<AddFood />)
  await fireEvent.press(screen.getByRole('button', { name: 'Scan barcode' }))
  await fireEvent.press(screen.getByText('scanner: type'))
  await fireEvent.changeText(screen.getByLabelText('Barcode number'), '123456789012345678')
  expect(screen.getByLabelText('Barcode number').props.value).toBe('12345678901234')
  await fireEvent.changeText(screen.getByLabelText('Barcode number'), '012345678905')
  await act(async () => { await fireEvent.press(screen.getByRole('button', { name: /^Look up barcode/ })) })
  expect(barcode).not.toHaveBeenCalled()
  expect(screen.getByText(/^420 kcal, /)).toBeTruthy()
})

it('from the number field one tap goes back to searching by name', async () => {
  mockScan = true
  await render(<AddFood />)
  await fireEvent.press(screen.getByRole('button', { name: 'Scan barcode' }))
  await fireEvent.press(screen.getByText('scanner: type'))
  await fireEvent.press(screen.getByRole('button', { name: 'Search by name' }))
  expect(field().props.keyboardType).toBeUndefined()
})

it('on a server a packet eaten before is still looked up', async () => {
  useAuthStore.setState({ place: 'server' })
  keep({ usual: [{ ...oats, barcode: '40000001' }] })
  const barcode = jest.spyOn(client.foodAPI, 'barcode').mockResolvedValue({ ...oats, barcode: '40000001', source: 'off' })
  await render(<AddFood />)
  await fireEvent.changeText(field(), '40000001')
  await fireEvent.press(screen.getByRole('button', { name: /^Look up barcode/ }))
  expect(barcode).toHaveBeenCalledWith('40000001')
})

// The plus takes a search row's 100 g; the packet's serving is still to be offered (#171).
const quick = { name: 'Banana', calories: 89, protein: 1, carbs: 23, fat: 0, fiber: 3, servings: 1, serving_size: '100 g', serving_quantity: 100, serving_unit: 'g' as const, barcode: '40000002' }
const packet = { ...quick, calories: 112, serving_size: '1 banana (126 g)', serving_quantity: 126, source: 'off' as const }
const byName = async () => { await act(async () => { await fireEvent.press(screen.getByTestId('food-result')) }) }
const byCode = async () => {
  await fireEvent.changeText(field(), quick.barcode)
  await act(async () => { await fireEvent.press(screen.getByRole('button', { name: /^Look up barcode/ })) })
}

it.each([['phone', 'name', byName], ['phone', 'barcode', byCode], ['server', 'name', byName], ['server', 'barcode', byCode]] as const)(
  'on a %s a quick-added packet opened by %s offers its serving, or what is held offline', async (place, _by, openIt) => {
    useAuthStore.setState({ place })
    keep({ usual: [quick] })
    const barcode = jest.spyOn(client.foodAPI, 'barcode').mockResolvedValue(packet)
    const view = await render(<AddFood />)
    await openIt()
    expect(barcode).toHaveBeenCalledWith(quick.barcode)
    await waitFor(() => expect(screen.getByText(/^112 kcal, /)).toBeTruthy())
    await view.unmount()

    barcode.mockRejectedValue(new Error('offline'))
    await render(<AddFood />)
    await openIt()
    await waitFor(() => expect(screen.getByText(/^89 kcal, /)).toBeTruthy())
  })

it('over time with no target, the fullest day is the full bowl', async () => {
  jest.spyOn(client.foodAPI, 'history').mockResolvedValue([{ date: todayStr(), calories: 700, protein: 1, carbs: 1, fat: 1, fiber: 0 }])
  await render(<FoodOverTime />)
  await waitFor(() => expect(screen.getByText('bowl 700 of 700')).toBeTruthy())
})
