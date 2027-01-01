// The hosted service's word that its shop is closed: who hears it, how long it is kept, and what it takes away.
import AsyncStorage from '@react-native-async-storage/async-storage'

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('./keys', () => ({ storeKey: () => 'test_madeup' }))
jest.mock('./revenuecat', () => {
  const store = { needsAccount: true, products: jest.fn(), current: jest.fn(), buy: jest.fn(), restore: jest.fn(), manage: jest.fn(), listen: jest.fn(), open: jest.fn() }
  return { store, revenueCat: () => store }
})
jest.mock('../lib/phoneAccount', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { create } = require('zustand')
  return { phoneAccount: { askGrant: jest.fn(async () => {}), use: create(() => ({ grant: { shop_id: 'SHOP-A', free_limits: { programs: 3 } }, session: 'in' })) } }
})
jest.mock('../lib/lyftr', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { create } = require('zustand')
  return {
    hostedUrl: 'https://hosted.example',
    client: { programAPI: { list: async () => [{}, {}, {}] } },
    useAuthStore: create(() => ({ user: { id: 1 } })),
    useServerInfo: () => null,
    useServerStore: create(() => ({ serverUrl: 'phone' })),
  }
})
const mockInfo = jest.fn()
jest.mock('@lyftr/shared', () => ({ ...jest.requireActual('@lyftr/shared'), testServerConnection: (url: string) => mockInfo(url) }))

import { act, renderHook, waitFor } from '@testing-library/react-native'
import { PHONE_OWNER } from '@lyftr/shared'
import { useServerStore } from '../lib/lyftr'
import { phoneAccount } from '../lib/phoneAccount'
import { askPrices, askShopClosed, limitMayApply, mayMakeNewRoutine, proForSale, refreshShop, sentLimits, useAccess, useSentLimits, useShop, useShopStart } from '.'
import { useClosed } from './closed'

const { store } = jest.requireMock('./revenuecat') as { store: Record<'products' | 'current' | 'open', jest.Mock> }
const says = (more: object) => mockInfo.mockResolvedValue({ ok: true, info: { name: 'Lyftr', ...more } })
const askGrant = phoneAccount!.askGrant as jest.Mock
const YEARLY = { status: 'on', plan: 'yearly', until: '2027-06-15' }

beforeEach(async () => {
  await AsyncStorage.clear()
  mockInfo.mockReset()
  useClosed.setState({ closed: false, openAt: null })
  phoneAccount!.use.setState({ grant: { shop_id: 'SHOP-A', free_limits: { programs: 3 } }, session: 'in' })
  askGrant.mockReset().mockResolvedValue(undefined)
  useShop.setState({ owner: null, kept: null, waiting: false })
  useServerStore.setState({ serverUrl: PHONE_OWNER.server_url })
  store.products.mockReset().mockResolvedValue([{ id: 'pro_yearly', price: '$29.99' }])
  store.current.mockReset().mockResolvedValue({ status: 'none' })
  store.open.mockReset().mockResolvedValue([])
})

it('open: sells, and holds the limit', async () => {
  says({ shop_closed: false })
  expect(await proForSale()).toBe(true)
  expect(sentLimits()).toEqual({ programs: 3 })
  expect(await mayMakeNewRoutine()).toBe(false)
})

it('closed: sells nothing, asks for no prices, and limits nobody', async () => {
  says({ shop_closed: true })
  expect(await proForSale()).toBe(false)
  expect(mockInfo).toHaveBeenCalledWith('https://hosted.example')
  await expect(askPrices()).rejects.toThrow()
  expect(store.products).not.toHaveBeenCalled()
  await refreshShop()
  expect(await mayMakeNewRoutine()).toBe(true)
  expect(limitMayApply('programs')).toBe(false)
  const { result } = await renderHook(() => ({ access: useAccess(), limits: useSentLimits() }))
  await waitFor(() => expect(result.current.access.record).toEqual({ status: 'none' }))
  expect(result.current).toMatchObject({ access: { shop: false, pro: null, closed: true }, limits: {} })
})

it('closed: who bought before has Pro as ever', async () => {
  says({ shop_closed: true })
  store.current.mockResolvedValue(YEARLY)
  await askShopClosed()
  const { result } = await renderHook(() => useAccess())
  await waitFor(() => expect(result.current).toMatchObject({ shop: true, pro: true }))
})

it.each([
  ['offline', () => mockInfo.mockResolvedValue({ ok: false, failure: { key: 'server.test.unreachable' } })],
  ['a request that breaks', () => mockInfo.mockRejectedValue(new Error('broken'))],
  ['an older server, which does not say', () => says({})],
  ['a word that is not a yes or no', () => says({ shop_closed: 'soon' })],
])('keeps the last word: %s', async (_, silence) => {
  for (const closed of [true, false]) {
    says({ shop_closed: closed })
    await askShopClosed()
    silence()
    await askShopClosed()
    expect(useClosed.getState().closed).toBe(closed)
    expect(await AsyncStorage.getItem('lyftr_shop_closed')).toBe(closed ? '1' : '0')
  }
})

it('finds the last word again after a restart with no network', async () => {
  await AsyncStorage.setItem('lyftr_shop_closed', '1')
  mockInfo.mockResolvedValue({ ok: false, failure: { key: 'server.test.unreachable' } })
  await jest.isolateModulesAsync(async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const again = require('./closed') as typeof import('./closed')
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    await require('@react-native-async-storage/async-storage').setItem('lyftr_shop_closed', '1')
    await again.askClosed()
    expect(again.useClosed.getState().closed).toBe(true)
  })
})

it('a server of one\'s own: our word is neither asked for nor heeded', async () => {
  useClosed.setState({ closed: true })
  useServerStore.setState({ serverUrl: 'http://own.example' })
  await askShopClosed()
  expect(mockInfo).not.toHaveBeenCalled()
  await expect(askPrices()).rejects.toThrow('nobody to sell to')
  const { result } = await renderHook(() => useAccess())
  expect(result.current).toEqual({ shop: false, pro: true, record: null, waiting: false })
})

describe('an account made while the shop was closed', () => {
  const early = () => phoneAccount!.use.setState({ grant: {} })
  const start = () => renderHook(() => { useShopStart(); return useAccess() })
  const hear = (closed: boolean | undefined) => act(async () => { says({ shop_closed: closed }); await askShopClosed() })

  it('asks for its shop_id once the shop opens, and Pro is there with it', async () => {
    early()
    await hear(true)
    const { result } = await start()
    expect(askGrant).not.toHaveBeenCalled()
    expect(result.current.shop).toBe(false)
    askGrant.mockImplementation(async () => { phoneAccount!.use.setState({ grant: { shop_id: 'SHOP-B', free_limits: { programs: 3 } } }) })
    await hear(false)
    await waitFor(() => expect(result.current).toMatchObject({ shop: true, pro: false }))
    await hear(false)
    expect(askGrant).toHaveBeenCalledTimes(1)
  })

  it('asks once for each answer, not over and over, while none comes', async () => {
    early()
    await start()
    await hear(false)
    expect(askGrant).toHaveBeenCalledTimes(1)
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000)
    await hear(false)
    now.mockRestore()
    expect(askGrant).toHaveBeenCalledTimes(2)
  })

  it.each<[string, boolean | undefined, () => void]>([
    ['while it is closed', true, early],
    ['on the word of an older server', undefined, early],
    ['with a shop_id', false, () => {}],
    ['when its session has ended', false, () => phoneAccount!.use.setState({ grant: {}, session: 'ended' })],
    ['on a server of one\'s own', false, () => { early(); useServerStore.setState({ serverUrl: 'http://own.example' }) }],
  ])('asks nothing %s', async (_, closed, arrange) => {
    await hear(closed)
    arrange()
    await start()
    expect(askGrant).not.toHaveBeenCalled()
  })
})
