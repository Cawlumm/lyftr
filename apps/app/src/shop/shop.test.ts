import AsyncStorage from '@react-native-async-storage/async-storage'

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

const mockList = jest.fn()
jest.mock('../lib/phoneAccount', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { create } = require('zustand')
  return { phoneAccount: { use: create(() => ({ grant: null, session: 'in' })) } }
})
jest.mock('../lib/lyftr', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { create } = require('zustand')
  return {
    client: { programAPI: { list: (...args: unknown[]) => mockList(...args) } },
    useAuthStore: create(() => ({ user: { id: 7 } })),
    useServerInfo: () => null,
    useServerStore: create(() => ({ serverUrl: 'phone' })),
  }
})

import { PHONE_OWNER, type Grant } from '@lyftr/shared'
import { phoneAccount } from '../lib/phoneAccount'
import { useServerStore } from '../lib/lyftr'
import { answered, askPrices, limitMayApply, useAccess, mayMakeNewRoutine, refreshShop, sentLimits, shop, usePrices, useShop, warmPrices } from '.'
import { renderHook } from '@testing-library/react-native'
import { approveFake, FAKE_DELAY, resetFake, setFake, fakeShop } from './fake'
import { resetTrySettings, TRY_LIMITS, setTrySettings } from './trySettings'

const routines = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1 }))
const granted = (grant: Grant | null) => phoneAccount!.use.setState({ grant })

beforeEach(async () => {
  FAKE_DELAY.ms = 0
  await AsyncStorage.clear()
  await resetFake()
  await resetTrySettings()
  useShop.setState({ kept: null, waiting: false })
  usePrices.setState({ owner: null, products: null })
  useServerStore.setState({ serverUrl: PHONE_OWNER.server_url })
  granted({ free_limits: { programs: 3 }, shop_id: 'MADEUPSHOPID' })
  mockList.mockReset().mockResolvedValue(routines(3))
})

describe('the pretend store', () => {
  it('buys, and holds what was bought', async () => {
    const bought = await fakeShop.buy('pro_once')
    expect(bought).toEqual({ outcome: 'bought', record: { status: 'on', plan: 'once', until: null } })
    expect(await fakeShop.current()).toMatchObject({ status: 'on', plan: 'once' })
  })

  it('sells to one account at a time: another begins with nothing, the first still has it', async () => {
    await fakeShop.buy('pro_once')
    granted({ shop_id: 'ANOTHERSHOPID' })
    expect(await fakeShop.current()).toEqual({ status: 'none' })
    granted({ shop_id: 'MADEUPSHOPID' })
    expect(await fakeShop.current()).toMatchObject({ status: 'on', plan: 'once' })
  })

  it('fails', async () => {
    await setFake({ next: 'fail' })
    await expect(fakeShop.buy('pro_yearly')).rejects.toThrow()
    await expect(fakeShop.restore()).rejects.toThrow()
    expect(await fakeShop.current()).toEqual({ status: 'none' })
  })

  it('is cancelled, buying nothing', async () => {
    await setFake({ next: 'cancel' })
    expect(await fakeShop.buy('pro_yearly')).toEqual({ outcome: 'cancelled' })
    expect(await fakeShop.current()).toEqual({ status: 'none' })
  })

  it('waits for approval, then has it', async () => {
    await setFake({ next: 'waiting' })
    expect(await fakeShop.buy('pro_monthly')).toEqual({ outcome: 'waiting' })
    expect(await fakeShop.current()).toEqual({ status: 'none' })
    await approveFake()
    expect(await fakeShop.current()).toMatchObject({ status: 'on', plan: 'monthly' })
  })

  it('gives no answer to anything', async () => {
    await setFake({ next: 'silent' })
    for (const call of [fakeShop.products(), fakeShop.current(), fakeShop.buy('pro_yearly'), fakeShop.restore()]) {
      await expect(call).rejects.toThrow('no answer')
    }
  })

  it('restores, or finds nothing', async () => {
    expect(await fakeShop.restore()).toEqual({ status: 'none' })
    await setFake({ restoreFinds: true })
    expect(await fakeShop.restore()).toMatchObject({ status: 'on', plan: 'yearly' })
  })
})

describe('the routine limit', () => {
  it('is the shop that is under test', () => expect(shop).toBe(fakeShop))

  it('stops a fourth routine', async () => {
    expect(await mayMakeNewRoutine()).toBe(false)
  })

  it('does not count the starter plan', async () => {
    mockList.mockResolvedValue([{ id: 1, starter: true }, { id: 2 }, { id: 3 }])
    expect(await mayMakeNewRoutine()).toBe(true)
  })

  it('lets Pro, an own server and no limit through', async () => {
    answered({ status: 'on', plan: 'once', until: null })
    await setFake({ holds: { status: 'on', plan: 'once', until: null } })
    expect(await mayMakeNewRoutine()).toBe(true)
    await resetFake()
    await setTrySettings({ ownServer: true })
    expect(await mayMakeNewRoutine()).toBe(true)
    await setTrySettings({ ownServer: false, limits: null })
    expect(await mayMakeNewRoutine()).toBe(true)
  })

  it('is the service\'s, and the try page stands over it', async () => {
    granted({ shop_id: 'MADEUPSHOPID' })
    expect(sentLimits()).toEqual({})
    expect(await mayMakeNewRoutine()).toBe(true)
    await setTrySettings({ limits: TRY_LIMITS })
    expect(await mayMakeNewRoutine()).toBe(false)
    await setTrySettings({ limits: { ...TRY_LIMITS, programs: 5 } })
    expect(await mayMakeNewRoutine()).toBe(true)
    await resetTrySettings()
    granted({ free_limits: { programs: 3 } })
    expect(sentLimits()).toEqual({ programs: 3 })
  })

  it('is nobody\'s on a server of one\'s own, whatever a hosted account on the phone was told', async () => {
    useServerStore.setState({ serverUrl: 'http://own.test' })
    expect(sentLimits()).toEqual({})
    expect(await mayMakeNewRoutine()).toBe(true)
  })

  it('the pretend store sells nothing there either, also where the try page says it is one', async () => {
    const asked = jest.spyOn(fakeShop, 'current')
    for (const arrange of [() => useServerStore.setState({ serverUrl: 'http://own.test' }), () => setTrySettings({ ownServer: true })]) {
      useServerStore.setState({ serverUrl: PHONE_OWNER.server_url })
      await arrange()
      const { result, unmount } = await renderHook(() => useAccess())
      expect(result.current).toEqual({ shop: false, pro: true, record: null, waiting: false })
      await refreshShop()
      await expect(askPrices()).rejects.toThrow('nobody to sell to')
      await unmount()
    }
    expect(asked).not.toHaveBeenCalled()
    asked.mockRestore()
  })

  it('does not say no when the store never answered, or the routines could not be read', async () => {
    await setFake({ next: 'silent' })
    expect(await mayMakeNewRoutine()).toBe(true)
    await setFake({ next: 'succeed' })
    mockList.mockRejectedValue(new Error('offline'))
    expect(await mayMakeNewRoutine()).toBe(true)
  })

  it('keeps the last answer while the store is silent', async () => {
    await setFake({ holds: { status: 'on', plan: 'yearly', until: '2027-01-01' } })
    await refreshShop()
    await setFake({ next: 'silent', holds: { status: 'none' } })
    await refreshShop()
    expect(useShop.getState().kept).toMatchObject({ status: 'on' })
    expect(await mayMakeNewRoutine()).toBe(true)
  })
})

it('asks nothing while the last answer is not a "no"', async () => {
  expect(limitMayApply('programs')).toBe(false)
  await setFake({ holds: { status: 'none' } })
  await refreshShop()
  expect(limitMayApply('programs')).toBe(true)
  await setTrySettings({ ownServer: true })
  expect(limitMayApply('programs')).toBe(false)
  answered({ status: 'on', plan: 'once', until: null })
  await setTrySettings({ ownServer: false })
  expect(limitMayApply('programs')).toBe(false)
})

describe('the prices, kept for this session', () => {
  const asked = jest.spyOn(fakeShop, 'products')
  beforeEach(() => { asked.mockClear() })

  it('are asked for once by whoever asks at the same time, and not ahead when they are there', async () => {
    warmPrices()
    await Promise.all([askPrices(), askPrices()])
    expect(asked).toHaveBeenCalledTimes(1)
    expect(usePrices.getState()).toMatchObject({ owner: 'MADEUPSHOPID', products: [{ price: '$29.99' }, {}, {}] })
    warmPrices()
    expect(asked).toHaveBeenCalledTimes(1)
    await askPrices()
    expect(asked).toHaveBeenCalledTimes(2)
    // Never on disk.
    expect(await AsyncStorage.getAllKeys()).not.toEqual(expect.arrayContaining([expect.stringMatching(/price/i)]))
  })

  it('asked for ahead and failed: says nothing, and the page asks once more', async () => {
    asked.mockRejectedValueOnce(new Error('no answer'))
    warmPrices()
    await askPrices()
    expect(asked).toHaveBeenCalledTimes(2)
    expect(usePrices.getState().products).toHaveLength(3)
    // The page's own failure is its to show.
    asked.mockRejectedValueOnce(new Error('no answer'))
    await expect(askPrices()).rejects.toThrow('no answer')
    expect(usePrices.getState().products).toHaveLength(3)
  })

  it('that come after the account changed are thrown away', async () => {
    const answer = askPrices()
    granted({ shop_id: 'ANOTHER' })
    await answer
    expect(usePrices.getState().products).toBeNull()
  })
})
