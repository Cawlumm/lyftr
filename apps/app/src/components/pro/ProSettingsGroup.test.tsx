import { render, screen } from '@testing-library/react-native'

let mockAccess: object = { shop: true, pro: false, record: { status: 'none' }, waiting: false }
jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('../../shop', () => ({
  useAccess: () => mockAccess,
  shop: { manage: async () => {} },
}))
const mockWarm = jest.fn()
jest.mock('../../shop/warmPro', () => ({ useWarmPro: (on: boolean) => mockWarm(on) }))
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }))

import { ProSettingsGroup } from './ProSettingsGroup'

it('has the Pro page one tap away where Pro is sold', async () => {
  await render(<ProSettingsGroup />)
  expect(screen.getByText('Get Pro')).toBeTruthy()
  expect(mockWarm).toHaveBeenCalledWith(true)
})

it('is not there on a server of one\'s own, where nothing is sold', async () => {
  const was = mockAccess
  mockAccess = { shop: false, pro: true, record: null, waiting: false }
  mockWarm.mockClear()
  await render(<ProSettingsGroup />)
  expect(screen.toJSON()).toBeNull()
  expect(mockWarm).not.toHaveBeenCalledWith(true)
  mockAccess = was
})

it('with the shop closed: only the way to bring a purchase back, and what was bought as ever', async () => {
  mockWarm.mockClear()
  mockAccess = { shop: false, pro: null, record: { status: 'none' }, waiting: false, closed: true }
  const { unmount } = await render(<ProSettingsGroup />)
  expect(screen.getByText('Restore purchase')).toBeTruthy()
  expect(mockWarm).not.toHaveBeenCalledWith(true)
  await unmount()
  mockAccess = { shop: true, pro: true, record: { status: 'on', plan: 'once', until: null }, waiting: false, closed: true }
  await render(<ProSettingsGroup />)
  expect(screen.queryByText('Restore purchase')).toBeNull()
  expect(screen.getByText('Pro, bought once')).toBeTruthy()
})

it.each([['runs', 'Then your plan begins.'], ['cancelled', 'Cancelled. You pay nothing.']] as const)('a free trial that is %s: until when, and what comes then', async (trial, then) => {
  mockAccess = { shop: true, pro: true, record: { status: 'on', plan: 'yearly', until: '2027-01-07', trial }, waiting: false }
  await render(<ProSettingsGroup />)
  expect(screen.getByText(/^Free trial until .*7/)).toBeTruthy()
  expect(screen.getByText(then)).toBeTruthy()
  expect(screen.getByText('Manage subscription')).toBeTruthy()
})
