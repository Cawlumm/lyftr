import { Platform } from 'react-native'
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
let mockRecord: object | null = null
let mockOpen: object[] = []
let mockShop = true
let mockOwn = false
const mockManage = jest.fn(async () => {})
jest.mock('../../shop', () => ({
  useAccess: () => ({ record: mockRecord }),
  useOwnServer: () => mockOwn,
  openPurchasesHere: async () => mockOpen,
  get shop() { return mockShop ? { manage: () => mockManage() } : null },
}))

import { PurchaseStillOpen, StillBilled } from './BillingNotes'

const BILLED = 'Deleting your account does not stop the payments to Apple. Cancel the subscription first.'
const NEUTRAL = 'If you subscribed through Apple, cancel it there.'
const OPEN = 'A purchase is still open. Until it is finished, no other account can buy on this phone.'

beforeEach(() => { mockRecord = null; mockOpen = []; mockShop = true; mockManage.mockClear() })

it.each([
  { status: 'on', plan: 'monthly', until: '2027-01-01' },
  { status: 'on', plan: 'once', until: null, renews: true },
])('tells somebody still billed that deleting does not stop it, with Manage (%o)', async (record) => {
  mockRecord = record
  await render(<StillBilled />)
  expect(screen.getByText(BILLED)).toBeTruthy()
  await fireEvent.press(screen.getByText('Manage subscription'))
  expect(mockManage).toHaveBeenCalled()
})

it.each([{ status: 'none' }, { status: 'ended', until: null }, { status: 'on', plan: 'once', until: null }])('says nothing to who is not billed (%o)', async (record) => {
  mockRecord = record
  await render(<StillBilled />)
  expect(screen.queryByText(BILLED)).toBeNull()
  expect(screen.queryByText(NEUTRAL)).toBeNull()
})

it.each([[null, true], [{ status: 'none' }, false]])('says where to cancel when it cannot know (%o, shop %s)', async (record, shop) => {
  mockRecord = record
  mockShop = shop
  await render(<StillBilled />)
  expect(screen.getByText(NEUTRAL)).toBeTruthy()
})

it('says nothing of money when an account of one\'s own server is deleted', async () => {
  mockOwn = true
  await render(<StillBilled />)
  expect(screen.toJSON()).toBeNull()
  mockOwn = false
})

it('warns at sign-out of a purchase still open', async () => {
  mockOpen = [{ state: 'waiting' }]
  await render(<PurchaseStillOpen asked />)
  await waitFor(() => expect(screen.getByText(OPEN)).toBeTruthy())
})

describe('by the store that is paid', () => {
  const os = Platform.OS
  afterEach(() => { Platform.OS = os })
  const GOOGLE = 'Deleting your account does not stop the payments to Google. Cancel the subscription first.'
  const YEAR = { status: 'on', plan: 'yearly', until: '2027-01-01' }

  it.each([
    ['android', undefined, GOOGLE, true], ['android', 'google', GOOGLE, true], ['android', 'apple', BILLED, false],
    ['ios', 'apple', BILLED, true], ['ios', 'google', GOOGLE, true],
  ] as const)('on %s, held by %s', async (phone, store, text, button) => {
    Platform.OS = phone
    mockRecord = { ...YEAR, ...(store && { store }) }
    await render(<StillBilled />)
    expect(screen.getByText(text)).toBeTruthy()
    // Apple's page is no use on an Android phone: it is said where to go.
    expect(!!screen.queryByText('Manage subscription')).toBe(button)
    expect(!!screen.queryByText(/^You subscribed (on an iPhone|in Google Play)/)).toBe(!!store && (store === 'google') !== (phone === 'android'))
  })

  it('names both stores on Android where it cannot know', async () => {
    Platform.OS = 'android'
    await render(<StillBilled />)
    expect(screen.getByText('If you subscribed in Google Play or with Apple, cancel it there.')).toBeTruthy()
  })
})
