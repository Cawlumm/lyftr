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
  { status: 'on', plan: 'monthly', until: '2027-01-01', renews: true },
  { status: 'on', plan: 'once', until: null, renews: true },
])('tells somebody still billed that deleting does not stop it, with Manage (%o)', async (record) => {
  mockRecord = record
  await render(<StillBilled />)
  expect(screen.getByText(BILLED)).toBeTruthy()
  await fireEvent.press(screen.getByText('Manage subscription'))
  expect(mockManage).toHaveBeenCalled()
})

it.each([{ status: 'none' }, { status: 'ended', until: null }, { status: 'on', plan: 'once', until: null }, { status: 'on', plan: 'yearly', until: '2027-01-08', renews: false }])('says nothing to who is not billed (%o)', async (record) => {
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
