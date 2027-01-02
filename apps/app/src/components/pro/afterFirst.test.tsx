import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
let mockGoalPro = false
jest.mock('../../lib/asked', () => ({ goalProSeen: () => mockGoalPro }))
const mockList = jest.fn()
const mockNow = jest.fn()
jest.mock('../../lib/phoneAccount', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { create } = require('zustand')
  return { phoneAccount: { now: () => mockNow(), use: create(() => ({ grant: null, session: 'in' })) } }
})
jest.mock('../../lib/lyftr', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { create } = require('zustand')
  return {
    client: { workoutAPI: { list: (...args: unknown[]) => mockList(...args) } },
    useAuthStore: create(() => ({ user: { id: 7 }, place: 'phone' })),
    useServerInfo: () => null,
    useServerStore: create(() => ({ serverUrl: 'phone' })),
    useWorkoutSession: create(() => ({ session: null })),
  }
})
// The page itself has its own tests; here only its way on.
jest.mock('./ProScreen', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Text } = require('react-native')
  return { ProScreen: ({ onDone }: { onDone: () => void }) => <Text onPress={onDone}>pro page</Text> }
})

import AsyncStorage from '@react-native-async-storage/async-storage'
import { PHONE_OWNER, type ActiveSession } from '@lyftr/shared'
import { AFTER_FIRST_WORKOUT } from '../../lib/afterFirstWorkout'
import { useAuthStore, useServerStore, useWorkoutSession } from '../../lib/lyftr'
import { phoneAccount } from '../../lib/phoneAccount'
import { useProShownStore } from '../../lib/proShown'
import { usePrices, useShop } from '../../shop'
import { FAKE_DELAY, fakeRecord, fakeShop, resetFake, setFake } from '../../shop/fake'
import { resetTrySettings, setTrySettings } from '../../shop/trySettings'
import { proAfterFirst, proDue } from './afterFirst'

const { Page } = proAfterFirst
const account = (shop_id: string) => phoneAccount!.use.setState({ grant: { free_limits: { programs: 3 }, shop_id } })
const workouts = (n: number) => mockList.mockResolvedValue(Array.from({ length: n }, (_, i) => ({ id: i + 1 })))
const marks = async () => (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('lyftr_pro_shown'))

beforeEach(async () => {
  FAKE_DELAY.ms = 0
  mockGoalPro = false
  await AsyncStorage.clear()
  useProShownStore.setState({ account: null, day: null })
  await resetFake()
  await resetTrySettings()
  useShop.setState({ owner: null, kept: null, waiting: false })
  usePrices.setState({ owner: null, products: null })
  useAuthStore.setState({ user: { id: 7 }, place: 'phone' } as never)
  useServerStore.setState({ serverUrl: PHONE_OWNER.server_url })
  useWorkoutSession.setState({ session: null })
  account('ONE')
  mockNow.mockReset().mockResolvedValue(true)
  mockList.mockReset()
  workouts(1)
})
afterEach(() => { jest.restoreAllMocks() })

it('is the last page after the first workout', () => {
  expect(AFTER_FIRST_WORKOUT.at(-1)).toBe(proAfterFirst)
})

it('is shown after the first finished workout of an account that can buy', async () => {
  expect(await proDue()).toBe(true)
  // The account's workouts were fetched before they were counted.
  expect(mockNow.mock.invocationCallOrder[0]).toBeLessThan(mockList.mock.invocationCallOrder[0])
})

describe('is not shown', () => {
  it.each<[string, () => unknown]>([
    ['to nobody signed in', () => useAuthStore.setState({ user: null })],
    ['with Pro on', () => setFake({ holds: fakeRecord('yearly') })],
    ['while a purchase waits for approval', () => useShop.setState({ owner: 'ONE', waiting: true })],
    ['when the store does not answer', () => setFake({ next: 'silent' })],
    ['when the store has no prices', () => jest.spyOn(fakeShop, 'products').mockResolvedValue([])],
    ['when the prices fail', () => jest.spyOn(fakeShop, 'products').mockRejectedValue(new Error('offline'))],
    ['on a server of one\'s own', () => useServerStore.setState({ serverUrl: 'https://gym.example.com' })],
    ['on what the try page calls one\'s own server', () => setTrySettings({ ownServer: true })],
    ['when the account cannot be reached', () => mockNow.mockResolvedValue(false)],
    ['when reaching the account fails', () => mockNow.mockRejectedValue(new Error('offline'))],
    ['when the workouts cannot be read', () => mockList.mockRejectedValue(new Error('offline'))],
    ['to an account with workouts from before, or an imported history', () => workouts(2)],
    ['to somebody who came to Pro from a goal', () => { mockGoalPro = true }],
    ['during a workout', () => useWorkoutSession.setState({ session: {} as ActiveSession })],
  ])('%s', async (_why, given) => {
    await given()
    // The finish page takes a failure for a no.
    expect(await proDue().catch(() => false)).toBe(false)
  })

  it('when another account signs in while it is asked', async () => {
    mockList.mockImplementation(async () => { account('TWO'); return [{ id: 1 }] })
    expect(await proDue()).toBe(false)
  })
})

describe('once for an account', () => {
  it('counts as shown from the moment it is up, and leads on when it is closed', async () => {
    const onDone = jest.fn()
    await render(<Page onDone={onDone} />)
    await waitFor(async () => expect(await marks()).toEqual(['lyftr_pro_shown:ONE']))
    expect(onDone).not.toHaveBeenCalled()
    expect(await proDue()).toBe(false)
    await fireEvent.press(screen.getByText('pro page'))
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('stays so after a sign-out and back in; another account has its own turn', async () => {
    await render(<Page onDone={jest.fn()} />)
    await waitFor(async () => expect(await marks()).toHaveLength(1))
    useAuthStore.setState({ user: null })
    // And a restart in between: only what the phone holds is left.
    useProShownStore.setState({ account: null, day: null })
    // The same account can have another number on the phone.
    useAuthStore.setState({ user: { id: 8 } } as never)
    expect(await proDue()).toBe(false)
    account('TWO')
    expect(await proDue()).toBe(true)
  })

  it('asking alone does not use it up', async () => {
    await proDue()
    expect(await marks()).toEqual([])
    expect(await proDue()).toBe(true)
  })
})
