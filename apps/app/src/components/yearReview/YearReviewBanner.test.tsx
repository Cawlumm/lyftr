import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { YearReviewBanner } from './YearReviewBanner'

const mockPush = jest.fn()
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }))
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

let mockInfo: { year_review?: boolean } | null = { year_review: true }
jest.mock('../../lib/lyftr', () => ({ ...jest.requireActual('../../lib/lyftr'), useServerInfo: () => mockInfo }))

const mockStore = new Map<string, string>()
let mockGetFails = false
jest.mock('../../lib/storage', () => ({
  storage: {
    get: async (k: string) => { if (mockGetFails) throw new Error('boom'); return mockStore.get(k) ?? null },
    set: async (k: string, v: string) => { mockStore.set(k, v) },
    remove: async (k: string) => { mockStore.delete(k) },
  },
}))

let mockToday = '2026-12-03'
jest.mock('@lyftr/shared', () => ({ ...jest.requireActual('@lyftr/shared'), todayStr: () => mockToday }))

beforeEach(() => {
  mockPush.mockClear()
  mockStore.clear()
  mockGetFails = false
  mockInfo = { year_review: true }
  mockToday = '2026-12-03'
})

describe('YearReviewBanner (en-US)', () => {
  it('shows in December when the server offers it and opens the recap', async () => {
    const { findByText, getByRole } = await render(<YearReviewBanner />)
    expect(await findByText('Your 2026 in Lyftr is ready')).toBeTruthy()
    fireEvent.press(getByRole('button', { name: /Your 2026/ }))
    expect(mockPush).toHaveBeenCalledWith('/year-review')
  })

  it('names January for the year just ended', async () => {
    mockToday = '2027-01-10'
    const { findByText } = await render(<YearReviewBanner />)
    expect(await findByText('Your 2026 in Lyftr is ready')).toBeTruthy()
  })

  it('stays away outside the window and without the server flag', async () => {
    mockToday = '2026-06-10'
    const a = await render(<YearReviewBanner />)
    await waitFor(() => expect(a.toJSON()).toBeNull())
    mockToday = '2026-12-03'
    mockInfo = null
    const b = await render(<YearReviewBanner />)
    await waitFor(() => expect(b.toJSON()).toBeNull())
  })

  it('dismisses for the year and stays dismissed', async () => {
    const first = await render(<YearReviewBanner />)
    fireEvent.press(await first.findByRole('button', { name: 'Hide' }))
    await waitFor(() => expect(first.toJSON()).toBeNull())
    expect(mockStore.get('lyftr.yearReview.dismissed.2026')).toBe('1')
    await first.unmount()
    const again = await render(<YearReviewBanner />)
    await waitFor(() => expect(again.toJSON()).toBeNull())
  })

  it('shows when storage cannot be read', async () => {
    mockGetFails = true
    const { findByText } = await render(<YearReviewBanner />)
    expect(await findByText('Your 2026 in Lyftr is ready')).toBeTruthy()
  })
})
