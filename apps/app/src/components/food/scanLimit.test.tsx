// Three packets a day are found for nothing where Pro is sold.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { router } from 'expo-router'
import { i18n, todayStr } from '@lyftr/shared'
import { client, useUsualFood } from '../../lib/lyftr'
import { useUses } from '../../shop/free'
import { freeAccount, UNLIMITED } from '../../testing/freeAccount'
import { setTrySettings } from '../../shop/trySettings'
import { AddFood } from './AddFood'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({ meal: 'lunch' }),
  Redirect: () => null,
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: View }
})

const product = { name: 'Oat bar', calories: 120, protein: 3, carbs: 20, fat: 3, fiber: 2, serving_size: '1 bar (30 g)', serving_quantity: 30, serving_unit: 'g' as const, barcode: '5000112637922', source: 'off' as const }
const CODE = '5000112637922'
let asked: jest.SpyInstance

beforeEach(async () => {
  jest.restoreAllMocks()
  jest.clearAllMocks()
  await mockAsyncStorage.clear()
  await i18n.changeLanguage('en')
  await freeAccount()
  useUsualFood.setState({ date: todayStr(), usual: [], yesterday: [], own: [], favorites: [], sync: async () => {} })
  jest.spyOn(client.foodAPI, 'search').mockResolvedValue([])
  asked = jest.spyOn(client.foodAPI, 'barcode').mockResolvedValue(product)
})

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })
const keyOf = async () => (await mockAsyncStorage.getAllKeys()).find((k: string) => k.startsWith('lyftr_free:'))
const open = async () => { await render(<AddFood />); await settle() }
const lookUp = async (code = CODE) => {
  await fireEvent.changeText(screen.getByPlaceholderText(i18n.t('food.add.placeholder')), code)
  await fireEvent.press(screen.getByRole('button', { name: /^Look up/ }))
  await settle()
}
const spend = async (scans: number, day = todayStr()) => {
  await open()
  await act(async () => { useUses.setState((s) => ({ uses: { ...s.uses!, scans, day } })) })
}

it('a packet that is found counts, and is kept for the next start', async () => {
  await open()
  await lookUp()
  expect(useUses.getState().uses).toMatchObject({ scans: 1, day: todayStr() })
  expect(JSON.parse((await mockAsyncStorage.getItem((await keyOf())!))!)).toMatchObject({ scans: 1 })
})

it.each<[string, unknown]>([
  ['an unknown code', Object.assign(new Error('no'), { response: { status: 404 } })],
  ['no network', new Error('offline')],
])('%s does not count', async (_name, err) => {
  asked.mockRejectedValue(err)
  await open()
  await lookUp()
  expect(useUses.getState().uses!.scans).toBe(0)
})

it('the fourth is not asked for: search by name leads, Pro is the second way', async () => {
  await spend(3)
  await lookUp()
  expect(asked).not.toHaveBeenCalled()
  expect(screen.getByText('3 of 3 free scans used today')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Scan without a limit with Pro' }))
  await waitFor(() => expect(router.push).toHaveBeenCalledWith('/pro?from=scans'))
})

it('the same packet looked up again is one scan, also once the three are used', async () => {
  await open()
  await lookUp()
  await lookUp()
  expect(useUses.getState().uses!.scans).toBe(1)
  await act(async () => { useUses.setState((s) => ({ uses: { ...s.uses!, scans: 3 } })) })
  await lookUp()
  expect(asked).toHaveBeenCalledTimes(3)
  expect(screen.queryByText('3 of 3 free scans used today')).toBeNull()
  expect(useUses.getState().uses!.scans).toBe(3)
})

it('a new day has three again', async () => {
  await spend(3, '2020-01-01')
  await lookUp()
  expect(asked).toHaveBeenCalled()
  expect(useUses.getState().uses).toMatchObject({ scans: 1, day: todayStr() })
})

it('a packet they have had before opens all the same, and does not count', async () => {
  useUsualFood.setState({ usual: [{ ...product, meal: 'lunch', servings: 1 }] as never })
  await spend(3)
  await lookUp()
  expect(screen.queryByText('3 of 3 free scans used today')).toBeNull()
  expect(useUses.getState().uses!.scans).toBe(3)
})

it.each(UNLIMITED)('no limit with %s', async (_name, arrange) => {
  await spend(3)
  await act(async () => { await arrange() })
  await lookUp()
  expect(asked).toHaveBeenCalled()
  expect(screen.queryByText('3 of 3 free scans used today')).toBeNull()
})

it('the number is the one the service sent', async () => {
  await setTrySettings({ limits: { scans_a_day: 1 } })
  await spend(1)
  await lookUp()
  expect(asked).not.toHaveBeenCalled()
  expect(screen.getByText('1 of 1 free scan used today')).toBeTruthy()
  expect(screen.getByText('You get a new one tomorrow. Searching by name is always free.')).toBeTruthy()
})
