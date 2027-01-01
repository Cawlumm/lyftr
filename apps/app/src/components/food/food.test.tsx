import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { AppState } from 'react-native'
import { router } from 'expo-router'
import { addDays } from 'date-fns/addDays'
import { dateToDay, dayToLocalDate, i18n, todayStr } from '@lyftr/shared'
import { client, useAuthStore, useLogOutbox, useServerStore, useSettingsStore, useUsualFood } from '../../lib/lyftr'
import { addFoods, useFoodNotice } from '../../lib/addFood'
import { startDayWatch } from '../../lib/newDay'
import { AddFood } from './AddFood'
import { FoodOverTime } from './FoodOverTime'
import { FoodDay } from './FoodDay'
import { TargetsSheet } from './TargetsSheet'

let mockParams: Record<string, string> = {}

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true, setParams: jest.fn(), dismissTo: jest.fn() },
  useFocusEffect: (run: () => void) => require('react').useEffect(run, [run]),
  useLocalSearchParams: () => mockParams,
  Redirect: () => null,
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: View }
})

const written = (name: string, calories: number, meal = 'breakfast', over: object = {}) =>
  ({ ...food(name, calories, meal), id: name.length + calories, logged_at: new Date().toISOString(), logged_on: todayStr(), ...over })
const food = (name: string, calories: number, meal = 'breakfast') =>
  ({ name, meal: meal as 'breakfast', calories, protein: 1, carbs: 2, fat: 3, fiber: 0, servings: 1, serving_size: '1 cup' })
const meal = () => { const h = new Date().getHours(); return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 21 ? 'dinner' : 'snacks' }

const keep = (over: object = {}) => useUsualFood.setState({ date: todayStr(), usual: [], yesterday: [], own: [], favorites: [], sync: async () => {}, ...over })

beforeEach(async () => {
  jest.restoreAllMocks()
  jest.clearAllMocks()
  mockParams = {}
  useAuthStore.setState({ user: { id: 7 } as any, isAuthenticated: true })
  await useLogOutbox.getState().removeForUser({ user_id: 7, server_url: useServerStore.getState().serverUrl })
  useLogOutbox.setState({ entries: [] })
  await i18n.changeLanguage('en')
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, calorie_target: 2000, protein_target: 160, targets_chosen: undefined }, loaded: true, fetch: async () => {} }))
  useFoodNotice.getState().clear()
  keep()
  jest.spyOn(client.foodAPI, 'list').mockResolvedValue([])
  jest.spyOn(client.foodAPI, 'log').mockImplementation(async (p: any) => ({ ...p, id: 1 }))
})

it('each meal stands once, with what was in it in one line, and opens where it stands', async () => {
  jest.spyOn(client.foodAPI, 'list').mockResolvedValue([written('Oats', 420), written('Coffee', 60), written('Rice', 640, 'lunch')])
  await render(<FoodDay />)
  await waitFor(() => expect(screen.getByText('Oats, Coffee')).toBeTruthy())
  for (const name of ['Breakfast', 'Lunch', 'Dinner', 'Snacks']) expect(screen.getAllByText(name)).toHaveLength(1)
  expect(screen.getByText('880')).toBeTruthy()
  expect(screen.queryByTestId('food-entry')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Breakfast, 480 kcal, Oats, Coffee' }))
  expect(screen.getAllByTestId('food-entry')).toHaveLength(2)
  expect(screen.queryByText('Oats, Coffee')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Add more to Breakfast' }))
  expect(router.push).toHaveBeenCalledWith(`/nutrition/log?meal=breakfast&date=${todayStr()}`)
  await fireEvent.press(screen.getByRole('button', { name: 'Dinner, nothing yet. Add food' }))
  expect(router.push).toHaveBeenLastCalledWith(`/nutrition/log?meal=dinner&date=${todayStr()}`)
})

it('left open on today over midnight, it goes along with the day; an earlier day stays', async () => {
  const tomorrow = dateToDay(addDays(new Date(), 1))
  const listen = jest.spyOn(AppState, 'addEventListener')
  const stop = startDayWatch()
  const front = listen.mock.calls[0][1] as (state: string) => void
  await render(<FoodDay />)
  await waitFor(() => expect(client.foodAPI.list).toHaveBeenLastCalledWith(todayStr()))
  jest.useFakeTimers({ now: addDays(new Date(), 1), doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'queueMicrotask', 'nextTick', 'performance'] })
  try {
    await act(async () => front('active'))
    await waitFor(() => expect(client.foodAPI.list).toHaveBeenLastCalledWith(tomorrow))
    expect(screen.getByText('Today')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Previous day' }))
    const kept = (client.foodAPI.list as jest.Mock).mock.lastCall
    jest.setSystemTime(addDays(new Date(), 1))
    await act(async () => front('active'))
    expect(client.foodAPI.list).toHaveBeenLastCalledWith(...kept!)
  } finally {
    stop()
    jest.useRealTimers()
  }
})

it('the number opens the jars, targets and food over time', async () => {
  jest.spyOn(client.foodAPI, 'list').mockResolvedValue([written('Oats', 420)])
  await render(<FoodDay />)
  await waitFor(() => expect(screen.getByText('159\u00a0g protein to go')).toBeTruthy())
  await fireEvent.press(screen.getByTestId('day-figure'))
  expect(screen.getByLabelText('Protein, 1 g, of 160 g')).toBeTruthy()
  expect(screen.getByText('420 of 2,000 kcal')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Food over time' }))
  await waitFor(() => expect(router.push).toHaveBeenCalledWith('/nutrition/trends'))
})

it('a food only on this phone marks its meal', async () => {
  useLogOutbox.setState({ entries: [{
    kind: 'food.log', client_id: 'c1', user_id: 7, server_url: useServerStore.getState().serverUrl, attempts: 0, state: 'pending', queued_at: new Date().toISOString(),
    payload: { name: 'Toast', meal: 'lunch', calories: 160, protein: 0, carbs: 0, fat: 0, servings: 1, logged_at: new Date().toISOString(), logged_on: todayStr(), client_id: 'c1' },
  } as any] })
  await render(<FoodDay />)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Lunch, 160 kcal, Toast, Not uploaded' })).toBeTruthy())
  expect(screen.getByTestId('meal-status-pending', { includeHiddenElements: true })).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: /^Lunch, 160 kcal/ }))
  expect(screen.getByRole('button', { name: 'Toast, Not uploaded' })).toBeTruthy()
})

it('several foods in a row: each plus writes at once, a second tap takes it back, and Done says how much', async () => {
  keep({ usual: [food('Oats', 420), food('Coffee', 60)] })
  const remove = jest.spyOn(client.foodAPI, 'delete').mockResolvedValue({} as any)
  await render(<AddFood />)
  await fireEvent.press(screen.getByRole('button', { name: 'Take Oats' }))
  await fireEvent.press(screen.getByRole('button', { name: 'Take Coffee' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Done, 480 kcal added' })).toBeTruthy())
  expect(client.foodAPI.log).toHaveBeenCalledTimes(2)
  expect(useFoodNotice.getState().notice).toMatchObject({ kind: 'added', count: 2 })
  await fireEvent.press(screen.getByRole('button', { name: 'Take Coffee' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Done, 420 kcal added' })).toBeTruthy())
  expect(remove).toHaveBeenCalledTimes(1)
  await fireEvent.press(screen.getByRole('button', { name: 'Done, 420 kcal added' }))
  expect(router.back).toHaveBeenCalled()
  // One Undo over all that stayed.
  await act(async () => { await useFoodNotice.getState().notice!.undo!() })
  expect(remove).toHaveBeenCalledTimes(2)
})

it('a photo only where there is one, and its credit with it', async () => {
  keep({ usual: [food('Oats', 420)] })
  const view = await render(<AddFood />)
  expect(screen.queryByTestId('food-photo', { includeHiddenElements: true })).toBeNull()
  expect(screen.queryByRole('link', { name: /Open Food Facts/ })).toBeNull()
  expect(screen.queryByText(/Open Food Facts/)).toBeNull()
  await view.unmount()
  keep({ usual: [{ ...food('Yogurt', 90), image_url: 'https://images.openfoodfacts.org/y.jpg' }, food('Oats', 420)] })
  await render(<AddFood />)
  expect(screen.getAllByTestId('food-photo', { includeHiddenElements: true })).toHaveLength(1)
  expect(screen.getByText('Photos: Open Food Facts contributors, CC BY-SA')).toBeTruthy()
})

it('a typed number is added in one tap', async () => {
  await render(<AddFood />)
  await fireEvent.changeText(screen.getByPlaceholderText('Food, brand or calories'), '350')
  await fireEvent.press(screen.getByRole('button', { name: /Add 350 kcal/ }))
  await waitFor(() => expect(client.foodAPI.log).toHaveBeenCalledWith(expect.objectContaining({ calories: 350, servings: 1 })))
})

it('an empty meal offers itself as yesterday, in one tap, with Undo over all of it', async () => {
  keep({ yesterday: [food('Oats', 420, meal()), food('Coffee', 60, meal())] })
  await render(<FoodDay />)
  await waitFor(() => expect(screen.getByText('2,000')).toBeTruthy())
  expect(screen.getByText('Oats +1 again')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Add Oats, Coffee, 480 kcal' }))
  await waitFor(() => expect(client.foodAPI.log).toHaveBeenCalledTimes(2))
  expect(useFoodNotice.getState().notice).toMatchObject({ kind: 'added', count: 2 })
  expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy()
})

it('a meal copied to today is written once, however often it is tapped', async () => {
  jest.spyOn(client.foodAPI, 'list').mockImplementation(async (params: any) => (params?.date === todayStr() ? [] : [written('Oats', 420)]))
  // No answer yet.
  let answer: () => void = () => {}
  jest.spyOn(client.foodAPI, 'log').mockImplementation((p: any) => new Promise((done) => { answer = () => done({ ...p, id: 1 }) }))
  await render(<FoodDay />)
  await fireEvent.press(screen.getByRole('button', { name: 'Previous day' }))
  await fireEvent.press(await screen.findByRole('button', { name: 'Breakfast, 420 kcal, Oats' }))
  const copy = () => screen.getByRole('button', { name: 'Copy Breakfast to today' })
  await fireEvent.press(copy())
  await fireEvent.press(copy())
  expect(client.foodAPI.log).toHaveBeenCalledTimes(1)
  expect(copy().props.accessibilityState).toMatchObject({ disabled: true })
  // Without an answer the save gives up seconds later, after the tests are over.
  await act(async () => answer())
  await waitFor(() => expect(useFoodNotice.getState().notice).toMatchObject({ kind: 'added', count: 1 }))
})

it('over the target is a word', async () => {
  jest.spyOn(client.foodAPI, 'list').mockResolvedValue([{ ...food('Cake', 2120), id: 3, logged_at: new Date().toISOString(), logged_on: todayStr() }])
  await render(<FoodDay />)
  await waitFor(() => expect(screen.getByText('kcal over')).toBeTruthy())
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

it('over time: every bowl says its figure, a day with nothing a dash, and opens its day', async () => {
  jest.useFakeTimers({ now: new Date(2026, 11, 28, 12), doNotFake: ['setTimeout', 'setInterval', 'setImmediate', 'nextTick', 'queueMicrotask'] })
  try {
    jest.spyOn(client.foodAPI, 'history').mockResolvedValue([
      { date: '2026-12-28', calories: 640, protein: 40, carbs: 80, fat: 10 },
      { date: '2026-12-20', calories: 2135, protein: 150, carbs: 200, fat: 60 },
    ])
    await render(<FoodOverTime />)
    await waitFor(() => expect(screen.getByRole('heading', { name: '2,135 kcal a day' })).toBeTruthy())
    expect(screen.getByText('December 15 to 21')).toBeTruthy()
    expect(screen.getByText('December 22 to 28')).toBeTruthy()
    expect(screen.getByText('640')).toBeTruthy()
    expect(screen.getAllByText('–')).toHaveLength(12)
    expect(screen.getAllByRole('button', { name: /nothing written down/ })).toHaveLength(12)
    // Said in words, drawn across each row.
    expect(screen.getByText('A full bowl is your 2,000. Tap a bowl to open its day.')).toBeTruthy()
    expect(screen.getAllByTestId('target-line', { includeHiddenElements: true })).toHaveLength(2)
    await fireEvent.press(screen.getByRole('button', { name: 'December 20, 2,135 kcal' }))
    expect(router.dismissTo).toHaveBeenCalledWith('/nutrition?date=2026-12-20')
  } finally { jest.useRealTimers() }
})

it('over time by week: a tap names the week and stays on the page', async () => {
  jest.spyOn(client.foodAPI, 'history').mockResolvedValue([{ date: todayStr(), calories: 640, protein: 40, carbs: 80, fat: 10 }])
  await render(<FoodOverTime />)
  await waitFor(() => expect(screen.getByRole('heading', { name: '640 kcal a day' })).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: 'Month' }))
  await fireEvent.press(screen.getAllByRole('button', { name: /nothing written down/ })[0])
  expect(screen.getByText(/^Nothing written down, week of /)).toBeTruthy()
  expect(router.dismissTo).not.toHaveBeenCalled()
})

it.each([['2026-01-05', true], ['2999-01-01', false], ['nonsense', false]])('the food page opened for %s', async (date, taken) => {
  mockParams = { date }
  await render(<FoodDay />)
  await waitFor(() => expect(client.foodAPI.list).toHaveBeenLastCalledWith(taken ? date : todayStr()))
  expect(router.setParams).toHaveBeenCalledWith({ entry: undefined, pending: undefined, date: undefined })
})

it('over time: one that did not come can be tried again', async () => {
  const history = jest.spyOn(client.foodAPI, 'history').mockRejectedValueOnce(new Error('offline')).mockResolvedValue([])
  await render(<FoodOverTime />)
  await waitFor(() => expect(screen.getByText("Couldn't load your food over time")).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: /try again/i }))
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Nothing written down yet' })).toBeTruthy())
  expect(history).toHaveBeenCalledTimes(2)
})

it('two foods of one name: only the one taken is ticked, and the other can still be taken', async () => {
  const hit = (calories: number) => ({ name: 'Cheese sandwich', brand: '', calories, protein: 9, carbs: 30, fat: 9, fiber: 1, serving_size: '100 g', serving_quantity: 100, source: 'usda' })
  jest.spyOn(client.foodAPI, 'search').mockResolvedValue([hit(249), hit(262)] as any)
  await render(<AddFood />)
  await fireEvent.changeText(screen.getByPlaceholderText('Food, brand or calories'), 'cheese sandwich')
  const plus = () => screen.getAllByRole('button', { name: 'Take Cheese sandwich' })
  await waitFor(() => expect(plus()).toHaveLength(2))
  await fireEvent.press(plus()[0])
  await waitFor(() => expect(client.foodAPI.log).toHaveBeenCalledTimes(1))
  expect(plus().map((b) => b.props.accessibilityState.selected)).toEqual([true, false])
  await fireEvent.press(plus()[1])
  await waitFor(() => expect(client.foodAPI.log).toHaveBeenCalledTimes(2))
  expect((client.foodAPI.log as jest.Mock).mock.calls.map((c) => c[0].calories)).toEqual([249, 262])
  expect(plus().map((b) => b.props.accessibilityState.selected)).toEqual([true, true])
})

it('a product nobody entered figures for comes last and says so', async () => {
  jest.spyOn(client.foodAPI, 'search').mockResolvedValue([
    { name: 'Oats blank', calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, serving_size: '100 g', source: 'off', no_numbers: true },
    { name: 'Oats water', calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, serving_size: '100 ml', source: 'off' },
  ])
  await render(<AddFood />)
  await fireEvent.changeText(screen.getByPlaceholderText('Food, brand or calories'), 'oats')
  await waitFor(() => expect(screen.getByText('100 g, no numbers')).toBeTruthy())
  expect(screen.getByText('+ adds 100 ml, 0 kcal')).toBeTruthy()
  expect(screen.getAllByTestId('food-result').map((r) => r.props.accessibilityLabel.split(',')[0])).toEqual(['Oats water', 'Oats blank'])
})

it('the plus takes the amount its row shows; the name reads the packet for its serving', async () => {
  const hit = { name: 'Banana', calories: 89, protein: 1, carbs: 23, fat: 0, fiber: 3, serving_size: '100 g', serving_quantity: 100, serving_unit: 'g' as const, barcode: '40000002', source: 'off' as const }
  jest.spyOn(client.foodAPI, 'search').mockResolvedValue([hit])
  const barcode = jest.spyOn(client.foodAPI, 'barcode').mockResolvedValue({ ...hit, calories: 112, serving_size: '1 banana (126 g)', serving_quantity: 126 })
  await render(<AddFood />)
  await fireEvent.changeText(screen.getByPlaceholderText('Food, brand or calories'), 'banana')
  await waitFor(() => expect(screen.getByText('+ adds 100\u00a0g, 89 kcal')).toBeTruthy())
  await act(async () => { await fireEvent.press(screen.getByRole('button', { name: 'Take Banana' })) })
  await waitFor(() => expect(client.foodAPI.log).toHaveBeenCalledWith(expect.objectContaining({ calories: 89, servings: 1, serving_quantity: 100 })))
  expect(barcode).not.toHaveBeenCalled()
  await act(async () => { await fireEvent.press(screen.getByTestId('food-result')) })
  expect(barcode).toHaveBeenCalledWith('40000002')
})

it('without targets the day has no bowl and no jars, only the figures', async () => {
  useAuthStore.setState({ place: 'phone' })
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, calorie_target: 0, protein_target: 0, carb_target: 0, fat_target: 0 } }))
  jest.spyOn(client.foodAPI, 'list').mockResolvedValue([written('Oats', 420)])
  await render(<FoodDay />)
  await waitFor(() => expect(screen.getByTestId('day-figure')).toBeTruthy())
  expect(screen.queryByTestId('day-bowl', { includeHiddenElements: true })).toBeNull()
  await fireEvent.press(screen.getByTestId('day-figure'))
  expect(screen.getByLabelText('Protein, 1 g')).toBeTruthy()
  expect(screen.getByText('1\u00a0g')).toBeTruthy()
  useAuthStore.setState({ place: 'server' })
})

// A new account is handed 2,000 by the server: nobody's choice, on Home and here alike.
it('targets nobody chose are no targets: what was eaten, nothing left, no line', async () => {
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, calorie_target: 2000, protein_target: 150, carb_target: 250, fat_target: 65, targets_chosen: false } }))
  jest.spyOn(client.foodAPI, 'list').mockResolvedValue([written('Oats', 420)])
  const day = await render(<FoodDay />)
  await waitFor(() => expect(screen.getByText('kcal eaten')).toBeTruthy())
  expect(screen.queryByText('kcal left')).toBeNull()
  expect(screen.queryByTestId('day-bowl', { includeHiddenElements: true })).toBeNull()
  await fireEvent.press(screen.getByTestId('day-figure'))
  expect(screen.queryByText(/of 2,000/)).toBeNull()
  await day.unmount()
  jest.spyOn(client.foodAPI, 'history').mockResolvedValue([{ date: todayStr(), calories: 640, protein: 40, carbs: 80, fat: 10 }])
  await render(<FoodOverTime />)
  await waitFor(() => expect(screen.getByText('Tap a bowl to open its day.')).toBeTruthy())
  expect(screen.queryByTestId('target-line', { includeHiddenElements: true })).toBeNull()
  expect(screen.queryByText(/2,000/)).toBeNull()
})

// The sheet of an account that chose nothing is empty, so the handed number can be typed and is saved.
it('with no targets chosen the sheet opens empty, and typing 2000 saves it', async () => {
  const update = jest.fn(async () => {})
  const before = useSettingsStore.getState()
  useSettingsStore.setState((s) => ({ update, settings: { ...s.settings, calorie_target: 2000, protein_target: 150, targets_chosen: false } }))
  await render(<TargetsSheet open onClose={jest.fn()} />)
  expect(screen.queryByText('2,000')).toBeNull()
  expect(screen.queryByText(/add up to/i)).toBeNull()
  await fireEvent.press(screen.getByLabelText(/^Calories, .*Type it$/))
  for (const key of ['2', '0', '0', '0']) await fireEvent.press(screen.getByRole('button', { name: key }))
  await fireEvent.press(screen.getByTestId('pad-away'))
  await act(async () => { await fireEvent.press(screen.getByRole('button', { name: 'Done' })) })
  expect(update).toHaveBeenCalledWith({ calorie_target: 2000 })
  useSettingsStore.setState({ update: before.update, settings: before.settings })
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

it('the sheet: photo large with its credit, the rest one tap away', async () => {
  keep({ usual: [{ ...food('Yogurt', 90), protein: 16, barcode: '0894700010137', serving_quantity: 170, serving_unit: 'g', image_url: 'https://images.openfoodfacts.org/y.jpg' }] })
  await render(<AddFood />)
  await fireEvent.press(screen.getByTestId('food-result'))
  expect(screen.getAllByTestId('food-photo', { includeHiddenElements: true })).toHaveLength(3)
  expect(screen.queryByText('Fat')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: '90 kcal, 16 g protein. All the figures' }))
  expect(screen.getByText('Fat')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Count in servings' })).toBeTruthy()
  expect(screen.queryByRole('tab', { name: 'Lunch' })).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: /, today$/ }))
  expect(screen.getByText('Lunch')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Add Yogurt to favorites' })).toBeTruthy()
})

const PHOTO = 'https://images.openfoodfacts.org/images/products/000/000/000/0001/front_en.3.400.jpg'
const SMALL = PHOTO.replace('.400.', '.200.')

it('shows the small photo already loaded while the large one comes', async () => {
  keep({ usual: [{ ...food('Oats', 420), image_url: PHOTO }] })
  await render(<AddFood />)
  await fireEvent.press(screen.getByTestId('food-result'))
  const shown = screen.getAllByTestId('food-photo', { includeHiddenElements: true }).map((i) => i.props.source.uri)
  // The row's, the same small one in the sheet, and the large one over it.
  expect(shown).toEqual([SMALL, SMALL, PHOTO])
})

it('an entry saved without touching its amount keeps its amount and its figures', async () => {
  const oil = written('Oil', 40, 'breakfast', { fat: 4.5, serving_size: '1 tsp (4.93 ml)', serving_quantity: 4.93, serving_unit: 'ml' })
  jest.spyOn(client.foodAPI, 'list').mockResolvedValue([oil])
  const update = jest.spyOn(client.foodAPI, 'update').mockResolvedValue(oil as any)
  await render(<FoodDay />)
  await waitFor(() => expect(screen.getByRole('button', { name: /^Breakfast, 40 kcal/ })).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: /^Breakfast, 40 kcal/ }))
  await fireEvent.press(screen.getByTestId('food-entry'))
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
  expect(update.mock.calls[0][1]).toMatchObject({ servings: 1, calories: 40, fat: 4.5 })
})

it('one serving is one serving when its size has two decimals', async () => {
  const oil = written('Oil', 80, 'breakfast', { servings: 2, serving_size: '1 tsp (4.93 ml)', serving_quantity: 4.93, serving_unit: 'ml' })
  jest.spyOn(client.foodAPI, 'list').mockResolvedValue([oil])
  const update = jest.spyOn(client.foodAPI, 'update').mockResolvedValue(oil as any)
  await render(<FoodDay />)
  await waitFor(() => expect(screen.getByRole('button', { name: /^Breakfast, 80 kcal/ })).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: /^Breakfast, 80 kcal/ }))
  await fireEvent.press(screen.getByTestId('food-entry'))
  await fireEvent.press(screen.getByRole('button', { name: /^A (serving|bowl|cup|plate)$/ }))
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
  expect(update.mock.calls[0][1]).toMatchObject({ servings: 1, calories: 40 })
})

it('puts a meal into a Spanish sentence with its article', async () => {
  await i18n.changeLanguage('es')
  expect((['breakfast', 'lunch', 'dinner', 'snacks'] as const).map((m) => i18n.t(`food.add.addTo.${m}`))).toEqual(['Agregar al desayuno', 'Agregar al almuerzo', 'Agregar a la cena', 'Agregar a los snacks'])
  expect(i18n.t('food.day.copyMeal.dinner')).toBe('Copiar la cena a hoy')
  await i18n.changeLanguage('en')
  expect(i18n.t('food.add.addTo.dinner')).toBe('Add to Dinner')
})

it('today has no day after it: the arrow stands, and does nothing', async () => {
  await render(<FoodDay />)
  await act(async () => {})
  expect(screen.getByRole('button', { name: 'Next day' }).props.accessibilityState).toMatchObject({ disabled: true })
})

it('an empty day shows "Set your targets" only when no target is set', async () => {
  const withTarget = await render(<FoodDay />)
  await waitFor(() => expect(screen.getByText(i18n.t('food.day.emptyTitle'))).toBeTruthy())
  expect(screen.queryByRole('button', { name: i18n.t('food.day.setTargets') })).toBeNull()
  await withTarget.unmount()

  useSettingsStore.setState((s) => ({ settings: { ...s.settings, targets_chosen: false } }))
  await render(<FoodDay />)
  await waitFor(() => expect(screen.getByText(i18n.t('food.day.emptyTitle'))).toBeTruthy())
  expect(screen.getByRole('button', { name: i18n.t('food.day.setTargets') })).toBeTruthy()
})

const yesterdayStr = () => dateToDay(addDays(dayToLocalDate(todayStr()), -1))
const outboxFood = (clientId: string, name: string, calories: number, meal: string, state: 'pending' | 'rejected', day: string) => ({
  kind: 'food.log', client_id: clientId, user_id: 7, server_url: useServerStore.getState().serverUrl, attempts: 0, state,
  queued_at: new Date().toISOString(),
  payload: { ...food(name, calories, meal), logged_at: new Date().toISOString(), logged_on: day, client_id: clientId },
} as any)

it('copy day copies saved and pending entries, skips rejected ones, and one Undo removes all copies', async () => {
  const prev = yesterdayStr()
  jest.spyOn(client.foodAPI, 'list').mockImplementation(async (d?: any) => (d === prev ? [written('Oats', 420, 'breakfast', { id: 11, logged_on: prev })] : []))
  let nextId = 100
  jest.spyOn(client.foodAPI, 'log').mockImplementation(async (p: any) => ({ ...p, id: ++nextId }))
  const remove = jest.spyOn(client.foodAPI, 'delete').mockResolvedValue({} as any)
  await useLogOutbox.getState().enqueue(outboxFood('p1', 'Toast', 160, 'lunch', 'pending', prev))
  await useLogOutbox.getState().enqueue(outboxFood('r1', 'BadFood', 300, 'dinner', 'rejected', prev))

  await render(<FoodDay />)
  await fireEvent.press(screen.getByRole('button', { name: 'Previous day' }))
  await fireEvent.press(await screen.findByRole('button', { name: i18n.t('food.day.copyDay') }))

  await waitFor(() => expect(useFoodNotice.getState().notice).toMatchObject({ kind: 'added', count: 2 }))
  const loggedNames = jest.mocked(client.foodAPI.log).mock.calls.map(([p]: any) => p.name)
  expect(loggedNames.sort()).toEqual(['Oats', 'Toast'])
  expect(loggedNames).not.toContain('BadFood')
  expect(useLogOutbox.getState().entries.map((e) => e.client_id)).toEqual(['p1', 'r1'])

  await act(async () => { await useFoodNotice.getState().notice!.undo!() })
  expect(remove).toHaveBeenCalledTimes(2)
  expect(remove).toHaveBeenCalledWith(101)
  expect(remove).toHaveBeenCalledWith(102)
})

it('copy day is shown for a pending-only day and one Undo reverses the copy', async () => {
  const prev = yesterdayStr()
  jest.spyOn(client.foodAPI, 'log').mockImplementation(async (p: any) => ({ ...p, id: 201 }))
  const remove = jest.spyOn(client.foodAPI, 'delete').mockResolvedValue({} as any)
  await useLogOutbox.getState().enqueue(outboxFood('p-only', 'Banana', 90, 'snacks', 'pending', prev))

  await render(<FoodDay />)
  await fireEvent.press(screen.getByRole('button', { name: 'Previous day' }))
  await fireEvent.press(await screen.findByRole('button', { name: i18n.t('food.day.copyDay') }))

  await waitFor(() => expect(useFoodNotice.getState().notice).toMatchObject({ kind: 'added', count: 1 }))
  expect(client.foodAPI.log).toHaveBeenCalledWith(expect.objectContaining({ name: 'Banana', meal: 'snacks', logged_on: todayStr() }))

  await act(async () => { await useFoodNotice.getState().notice!.undo!() })
  expect(remove).toHaveBeenCalledWith(201)
})

it('copy day is hidden when the day has only rejected entries', async () => {
  const prev = yesterdayStr()
  await useLogOutbox.getState().enqueue(outboxFood('r-only', 'BadFood', 300, 'dinner', 'rejected', prev))

  await render(<FoodDay />)
  await fireEvent.press(screen.getByRole('button', { name: 'Previous day' }))
  await waitFor(() => expect(client.foodAPI.list).toHaveBeenLastCalledWith(prev))
  expect(screen.queryByRole('button', { name: i18n.t('food.day.copyDay') })).toBeNull()
})

it('copy meal copies saved and pending entries, skips rejected ones, and one Undo removes all copies', async () => {
  const prev = yesterdayStr()
  jest.spyOn(client.foodAPI, 'list').mockImplementation(async (d?: any) => (d === prev ? [written('Oats', 420, 'breakfast', { id: 12, logged_on: prev })] : []))
  let nextId = 300
  jest.spyOn(client.foodAPI, 'log').mockImplementation(async (p: any) => ({ ...p, id: ++nextId }))
  const remove = jest.spyOn(client.foodAPI, 'delete').mockResolvedValue({} as any)
  await useLogOutbox.getState().enqueue(outboxFood('mp1', 'Coffee', 60, 'breakfast', 'pending', prev))
  await useLogOutbox.getState().enqueue(outboxFood('mr1', 'BadEgg', 150, 'breakfast', 'rejected', prev))

  await render(<FoodDay />)
  await fireEvent.press(screen.getByRole('button', { name: 'Previous day' }))
  await fireEvent.press(await screen.findByRole('button', { name: /^Breakfast, 480 kcal/ }))
  await fireEvent.press(await screen.findByRole('button', { name: 'Copy Breakfast to today' }))

  await waitFor(() => expect(useFoodNotice.getState().notice).toMatchObject({ kind: 'added', count: 2 }))
  const loggedNames = jest.mocked(client.foodAPI.log).mock.calls.map(([p]: any) => p.name)
  expect(loggedNames.sort()).toEqual(['Coffee', 'Oats'])
  expect(loggedNames).not.toContain('BadEgg')

  await act(async () => { await useFoodNotice.getState().notice!.undo!() })
  expect(remove).toHaveBeenCalledTimes(2)
  expect(remove).toHaveBeenCalledWith(301)
  expect(remove).toHaveBeenCalledWith(302)
})

it('copy meal is shown for a pending-only meal and one Undo reverses the copy', async () => {
  const prev = yesterdayStr()
  jest.spyOn(client.foodAPI, 'log').mockImplementation(async (p: any) => ({ ...p, id: 401 }))
  const remove = jest.spyOn(client.foodAPI, 'delete').mockResolvedValue({} as any)
  await useLogOutbox.getState().enqueue(outboxFood('mp-only', 'Toast', 160, 'lunch', 'pending', prev))

  await render(<FoodDay />)
  await fireEvent.press(screen.getByRole('button', { name: 'Previous day' }))
  await fireEvent.press(await screen.findByRole('button', { name: /^Lunch, 160 kcal/ }))
  await fireEvent.press(await screen.findByRole('button', { name: 'Copy Lunch to today' }))

  await waitFor(() => expect(useFoodNotice.getState().notice).toMatchObject({ kind: 'added', count: 1 }))
  expect(client.foodAPI.log).toHaveBeenCalledWith(expect.objectContaining({ name: 'Toast', meal: 'lunch', logged_on: todayStr() }))

  await act(async () => { await useFoodNotice.getState().notice!.undo!() })
  expect(remove).toHaveBeenCalledWith(401)
})

it('copy meal is hidden when the meal has only rejected entries', async () => {
  const prev = yesterdayStr()
  await useLogOutbox.getState().enqueue(outboxFood('mr-only', 'BadFood', 300, 'dinner', 'rejected', prev))

  await render(<FoodDay />)
  await fireEvent.press(screen.getByRole('button', { name: 'Previous day' }))
  await fireEvent.press(await screen.findByRole('button', { name: /^Dinner, 0 kcal/ }))
  expect(screen.queryByRole('button', { name: 'Copy Dinner to today' })).toBeNull()
})

it('copy day is hidden while the day is still loading even with pending entries, and appears once loaded', async () => {
  const prev = yesterdayStr()
  let resolvePrev!: (list: any[]) => void
  jest.spyOn(client.foodAPI, 'list').mockImplementation((d?: any) => (
    d === prev ? new Promise((resolve) => { resolvePrev = resolve }) : Promise.resolve([])
  ))
  await useLogOutbox.getState().enqueue(outboxFood('p-loading', 'Banana', 90, 'snacks', 'pending', prev))

  await render(<FoodDay />)
  await fireEvent.press(screen.getByRole('button', { name: 'Previous day' }))
  await waitFor(() => expect(client.foodAPI.list).toHaveBeenLastCalledWith(prev))
  expect(screen.queryByRole('button', { name: i18n.t('food.day.copyDay') })).toBeNull()

  await act(async () => { resolvePrev([]) })
  expect(await screen.findByRole('button', { name: i18n.t('food.day.copyDay') })).toBeTruthy()
})

it('copy day is shown for pending entries after loading fails', async () => {
  const prev = yesterdayStr()
  jest.spyOn(client.foodAPI, 'list').mockImplementation(async (d?: any) => {
    if (d === prev) throw new Error('offline')
    return []
  })
  await useLogOutbox.getState().enqueue(outboxFood('p-error', 'Banana', 90, 'snacks', 'pending', prev))

  await render(<FoodDay />)
  await fireEvent.press(screen.getByRole('button', { name: 'Previous day' }))
  await waitFor(() => expect(screen.getByText(i18n.t('food.diary.loadFailed'))).toBeTruthy())
  expect(screen.getByRole('button', { name: i18n.t('food.day.copyDay') })).toBeTruthy()
})
