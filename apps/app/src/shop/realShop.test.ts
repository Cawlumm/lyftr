// The app's shop layer over a real store: who it is for, and what one account may see of another.
import AsyncStorage from '@react-native-async-storage/async-storage'

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('./keys', () => ({ storeKey: () => 'test_madeup' }))
jest.mock('./revenuecat', () => {
  const store = { needsAccount: true, products: jest.fn(), current: jest.fn(), buy: jest.fn(), restore: jest.fn(), manage: jest.fn(), listen: jest.fn(), open: jest.fn() }
  return { store, revenueCat: jest.fn(() => store) }
})
jest.mock('../lib/phoneAccount', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { create } = require('zustand')
  return { phoneAccount: { use: create(() => ({ grant: null, session: 'in' })) } }
})
jest.mock('../lib/lyftr', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { create } = require('zustand')
  const mockServer = create(() => ({ serverUrl: 'phone' }))
  return {
    client: { programAPI: { list: async () => [] } },
    hostedUrl: 'https://hosted.example',
    useServerInfo: () => (mockServer.getState().serverUrl === 'http://shows.example' ? { demo_mode: true } : null),
    useAuthStore: create(() => ({ user: { id: 1 } })),
    useServerStore: mockServer,
  }
})

import { Platform } from 'react-native'
import { PHONE_OWNER, type Grant } from '@lyftr/shared'
import { act, renderHook, waitFor } from '@testing-library/react-native'
import { phoneAccount } from '../lib/phoneAccount'
import { useAuthStore, useServerStore } from '../lib/lyftr'
import { askPrices, limitMayApply, mayMakeNewRoutine, openPurchasesHere, proForSale, refreshShop, shop, shopAccount, useAccess, useProShown, useShop, useShopStart } from '.'

const granted = (grant: Grant | null) => phoneAccount!.use.setState({ grant })
const YEARLY = { status: 'on', plan: 'yearly', until: '2027-06-15' } as const
const { store: mockStore, revenueCat } = jest.requireMock('./revenuecat') as {
  store: Record<'products' | 'current' | 'buy' | 'restore' | 'manage' | 'listen' | 'open', jest.Mock>
  revenueCat: jest.Mock<unknown, [{ apiKey: string; who: () => string | null }]>
}
const { who } = revenueCat.mock.calls[0][0]
const heard = mockStore.listen.mock.calls[0][0] as (shopId: string, record: object) => void

beforeEach(async () => {
  await AsyncStorage.clear()
  useShop.setState({ owner: null, kept: null, waiting: false })
  useServerStore.setState({ serverUrl: PHONE_OWNER.server_url })
  useAuthStore.setState({ user: { id: 1 } as never })
  granted({ shop_id: 'SHOP-A', free_limits: { programs: 3 } })
  phoneAccount!.use.setState({ session: 'in' })
  mockStore.open.mockReset().mockResolvedValue([])
  mockStore.current.mockReset().mockResolvedValue({ status: 'none' })
})

it('is the shop wherever there is a key', () => {
  expect(shop).toBe(mockStore)
  expect(who()).toBe('SHOP-A')
})

it.each([
  ['the phone without a hosted account', () => granted(null)],
  ['an account without a shop_id', () => granted({ free_limits: { programs: 3 } })],
  ['nobody signed in', () => useAuthStore.setState({ user: null })],
])('asks the store nothing on %s, and shows no shop', async (_, arrange) => {
  arrange()
  expect(who()).toBeNull()
  await refreshShop()
  expect(await mayMakeNewRoutine()).toBe(true)
  expect(limitMayApply('programs')).toBe(false)
  const { result } = await renderHook(() => useAccess())
  expect(result.current).toMatchObject({ shop: false, pro: false })
  expect(mockStore.current).not.toHaveBeenCalled()
})

it('does not carry Pro from one account to the next', async () => {
  mockStore.current.mockResolvedValue(YEARLY)
  const { result } = await renderHook(() => useAccess())
  await waitFor(() => expect(result.current.pro).toBe(true))
  mockStore.current.mockRejectedValue(new Error('offline'))
  granted({ shop_id: 'SHOP-B' })
  await waitFor(() => expect(useShop.getState().owner).toBe('SHOP-B'))
  expect(result.current.pro).toBeNull()
  granted(null)
  await waitFor(() => expect(result.current).toMatchObject({ shop: false, record: null }))
})

it('keeps the last answer of the account when the store gives none', async () => {
  mockStore.current.mockResolvedValue(YEARLY)
  await refreshShop()
  mockStore.current.mockRejectedValue(new Error('offline'))
  useShop.setState({ owner: null, kept: null })
  await refreshShop()
  expect(useShop.getState().kept).toEqual(YEARLY)
})

it('takes the store\'s own news only for the account it is about', async () => {
  await refreshShop()
  heard('SHOP-B', YEARLY)
  await new Promise((done) => setImmediate(done))
  expect(useShop.getState().kept).toEqual({ status: 'none' })
  heard('SHOP-A', YEARLY)
  await waitFor(() => expect(useShop.getState().kept).toEqual(YEARLY))
})

it('asks the store nothing for a session that has ended, or for an account that is gone', async () => {
  phoneAccount!.use.setState({ session: 'ended' })
  expect(who()).toBeNull()
})

it('says what still waits by the store\'s note, and no longer once that is gone', async () => {
  mockStore.open.mockResolvedValue([{ shopId: 'SHOP-A', product: 'pro_yearly', state: 'waiting', at: Date.now() }])
  await refreshShop()
  expect(useShop.getState().waiting).toBe(true)
  mockStore.open.mockResolvedValue([])
  await refreshShop()
  expect(useShop.getState().waiting).toBe(false)
})

describe('on a server of one\'s own', () => {
  const OWN = 'http://own.example'
  const go = (serverUrl: string, grant: Grant | null) => act(async () => { granted(grant); useServerStore.setState({ serverUrl }) })
  const A = { shop_id: 'SHOP-A', free_limits: { programs: 3 } }
  const OPEN = { shop: false, pro: true, record: null, waiting: false }
  const asked = () => [mockStore.current, mockStore.products, mockStore.buy, mockStore.restore, mockStore.manage].reduce((n, f) => n + f.mock.calls.length, 0)
  beforeEach(() => { for (const f of [mockStore.products, mockStore.buy, mockStore.restore, mockStore.manage]) f.mockClear() })

  it('has all of Pro, and the store is asked and told nothing', async () => {
    await go(OWN, A)
    mockStore.current.mockClear()
    expect(who()).toBeNull()
    const { result } = await renderHook(() => { useShopStart(); return useAccess() })
    expect(result.current).toEqual(OPEN)
    await refreshShop()
    await expect(askPrices()).rejects.toThrow('nobody to sell to')
    expect(await proForSale()).toBe(false)
    expect(await mayMakeNewRoutine()).toBe(true)
    expect([limitMayApply('programs'), shopAccount()]).toEqual([false, null])
    expect(asked()).toBe(0)
    // Nothing of it is written down: it could be taken for an account's answer.
    expect((await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('lyftr_pro'))).toEqual([])
  })

  it('is there while its server does not answer, and not for who is not signed in', async () => {
    await go(OWN, null)
    const { result } = await renderHook(() => useAccess())
    expect(result.current.pro).toBe(true)
    await act(async () => { useAuthStore.setState({ user: null }) })
    expect(result.current).toMatchObject({ shop: false, pro: false })
  })

  it.each([
    ['our service by its address', { serverUrl: 'https://hosted.example' }],
    ['the same, typed another way', { serverUrl: 'http://hosted.example' }],
    ['the demo', { serverUrl: 'https://lyftr-demo.fly.dev', demo: true }],
    ['the demo by its address', { serverUrl: 'https://lyftr-demo.fly.dev' }],
    ['a server that says it is a demo', { serverUrl: 'http://shows.example' }],
    ['no address yet', { serverUrl: '' }],
  ])('is not %s', async (_, server) => {
    useServerStore.setState(server as never)
    const { result } = await renderHook(() => useAccess())
    expect(result.current).toMatchObject({ shop: false, pro: false })
    useServerStore.setState({ demo: false } as never)
  })

  it('from an account with Pro and back: open there, and Pro again by the account\'s own answer', async () => {
    mockStore.current.mockResolvedValue(YEARLY)
    const { result } = await renderHook(() => useAccess())
    await waitFor(() => expect(result.current).toMatchObject({ shop: true, pro: true, record: YEARLY }))
    await go(OWN, null)
    expect(result.current).toEqual(OPEN)
    // Back with no network: what the store last said of this account.
    mockStore.current.mockRejectedValue(new Error('offline'))
    await go(PHONE_OWNER.server_url, A)
    await waitFor(() => expect(result.current).toMatchObject({ shop: true, pro: true, record: YEARLY }))
    // Back as another account: neither the first one's Pro nor the own server's.
    await go(OWN, null)
    mockStore.current.mockResolvedValue({ status: 'none' })
    await go(PHONE_OWNER.server_url, { shop_id: 'SHOP-B', free_limits: { programs: 3 } })
    expect(result.current.record).not.toEqual(YEARLY)
    await waitFor(() => expect(result.current).toMatchObject({ shop: true, pro: false, record: { status: 'none' } }))
  })

  it('to an account without Pro: sold and limited again; with no answer yet, not a no and not a yes', async () => {
    await go(OWN, null)
    const { result } = await renderHook(() => useAccess())
    expect(result.current.pro).toBe(true)
    mockStore.current.mockRejectedValue(new Error('offline'))
    await go(PHONE_OWNER.server_url, A)
    expect(result.current).toMatchObject({ shop: true, pro: null })
    mockStore.current.mockResolvedValue({ status: 'none' })
    await act(() => refreshShop())
    expect(result.current).toMatchObject({ shop: true, pro: false })
    expect(limitMayApply('programs')).toBe(true)
  })

  it('an answer on its way when the server changed is not kept for anybody', async () => {
    let answer = (_: object) => {}
    mockStore.current.mockImplementation(() => new Promise((done) => { answer = done }))
    const { result } = await renderHook(() => useAccess())
    await waitFor(() => expect(mockStore.current).toHaveBeenCalled())
    await go(OWN, null)
    await act(async () => { answer({ status: 'none' }) })
    expect(result.current).toEqual(OPEN)
    heard('SHOP-A', { status: 'none' })
    expect(result.current).toEqual(OPEN)
  })

  it('leaves an account\'s open purchase alone, and says it again there', async () => {
    mockStore.open.mockResolvedValue([{ shopId: 'SHOP-A', product: 'pro_yearly', state: 'waiting', at: Date.now(), since: 0 }])
    await go(OWN, null)
    expect(await openPurchasesHere()).toEqual([])
    const { result } = await renderHook(() => useAccess())
    expect(result.current.waiting).toBe(false)
    await go(PHONE_OWNER.server_url, A)
    await waitFor(() => expect(result.current.waiting).toBe(true))
    expect(await openPurchasesHere()).toHaveLength(1)
  })
})

it.each([
  ['a hosted account', () => {}, true],
  ['the phone without one', () => granted(null), false],
  ['nobody signed in', () => useAuthStore.setState({ user: null }), false],
  ['a server of one\'s own', () => useServerStore.setState({ serverUrl: 'http://own.example' }), true],
])('shows the Pro parts to %s: %s', async (_, arrange, shown) => {
  arrange()
  const { result } = await renderHook(() => useProShown())
  expect(result.current).toBe(shown)
})

it('shows Pro from the iPhone on an Android phone that has a shop, and all that is in it', async () => {
  const os = Platform.OS
  Platform.OS = 'android'
  mockStore.current.mockResolvedValue({ ...YEARLY, store: 'apple' })
  const { result } = await renderHook(() => ({ access: useAccess(), shown: useProShown() }))
  // "Change this week" goes by these two (components/fit).
  await waitFor(() => expect(result.current).toMatchObject({ shown: true, access: { shop: true, pro: true, record: { store: 'apple' } } }))
  expect(await mayMakeNewRoutine()).toBe(true)
  Platform.OS = os
})
