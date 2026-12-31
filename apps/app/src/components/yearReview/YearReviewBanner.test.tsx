import { Text } from 'react-native'
import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import { BANNER_WAIT_MS, YearReviewBanner, useYearReviewBanner } from './YearReviewBanner'

// The dashboard's use: hold the skeleton while pending, then draw the banner with the content.
function Host() {
  const state = useYearReviewBanner()
  return state.pending ? <Text>skeleton</Text> : <><YearReviewBanner state={state} /><Text>content</Text></>
}

const mockPush = jest.fn()
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }))
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

let mockInfo: { year_review?: boolean } | null = { year_review: true }

const mockStore = new Map<string, string>()
let mockGetFails = false
jest.mock('../../lib/storage', () => ({
  storage: {
    get: async (k: string) => { if (mockGetFails) throw new Error('boom'); return mockStore.get(k) ?? null },
    set: async (k: string, v: string) => { mockStore.set(k, v) },
    remove: async (k: string) => { mockStore.delete(k) },
  },
}))

let mockWorkouts = 12
const mockYear = jest.fn(async (_year?: number) => ({ workouts: mockWorkouts, eligible: mockWorkouts >= 10 }))
jest.mock('../../lib/lyftr', () => ({
  ...jest.requireActual('../../lib/lyftr'),
  useServerInfo: () => mockInfo,
  client: { statsAPI: { year: (y?: number) => mockYear(y) } },
}))

let mockToday = '2026-12-03'
jest.mock('@lyftr/shared', () => ({ ...jest.requireActual('@lyftr/shared'), todayStr: () => mockToday }))

beforeEach(() => {
  mockPush.mockClear()
  mockStore.clear()
  mockGetFails = false
  mockInfo = { year_review: true }
  mockToday = '2026-12-03'
  mockWorkouts = 12
  mockYear.mockClear()
})

describe('YearReviewBanner (en-US)', () => {
  it('shows in December when the server offers it and opens the recap', async () => {
    const { findByText, getByRole } = await render(<Host />)
    expect(await findByText('Your 2026 in Lyftr is ready')).toBeTruthy()
    fireEvent.press(getByRole('button', { name: /Your 2026/ }))
    expect(mockPush).toHaveBeenCalledWith('/year-review')
  })

  it('names January for the year just ended', async () => {
    mockToday = '2027-01-10'
    const { findByText } = await render(<Host />)
    expect(await findByText('Your 2026 in Lyftr is ready')).toBeTruthy()
  })

  it('stays away outside the window and without the server flag', async () => {
    mockToday = '2026-06-10'
    const a = await render(<Host />)
    await waitFor(() => expect(a.queryByText('content')).toBeTruthy())
    expect(a.queryByText(/is ready/)).toBeNull()
    mockToday = '2026-12-03'
    mockInfo = { year_review: false }
    const b = await render(<Host />)
    await waitFor(() => expect(b.queryByText('content')).toBeTruthy())
    expect(b.queryByText(/is ready/)).toBeNull()
  })

  it('stays away for an account with no workouts that year, and asks for the recap year', async () => {
    mockWorkouts = 0
    const { findByText, queryByText } = await render(<Host />)
    expect(await findByText('content')).toBeTruthy()
    expect(queryByText(/is ready/)).toBeNull()
    expect(mockYear).toHaveBeenCalledWith(2026)
  })

  it('does not call a year ready that the recap still calls almost ready', async () => {
    mockWorkouts = 9
    const { findByText, queryByText } = await render(<Host />)
    expect(await findByText('content')).toBeTruthy()
    await waitFor(() => expect(mockYear).toHaveBeenCalled())
    expect(queryByText(/is ready/)).toBeNull()
  })

  it('asks nothing when the banner cannot show', async () => {
    mockInfo = { year_review: false }
    const a = await render(<Host />)
    await waitFor(() => expect(a.queryByText('content')).toBeTruthy())
    mockStore.set('lyftr.yearReview.dismissed.2026', '1')
    mockInfo = { year_review: true }
    const b = await render(<Host />)
    await waitFor(() => expect(b.queryByText('content')).toBeTruthy())
    mockToday = '2026-06-10'
    await render(<Host />)
    expect(mockYear).not.toHaveBeenCalled()
  })

  it('asks once per mount, before the server info arrives', async () => {
    mockInfo = null
    const { rerender, findByText } = await render(<Host />)
    await waitFor(() => expect(mockYear).toHaveBeenCalledTimes(1))
    mockInfo = { year_review: true }
    await rerender(<Host />)
    expect(await findByText('Your 2026 in Lyftr is ready')).toBeTruthy()
    expect(mockYear).toHaveBeenCalledTimes(1)
  })

  it('stays away when the count cannot be read', async () => {
    mockYear.mockRejectedValueOnce(new Error('boom'))
    const { findByText, queryByText } = await render(<Host />)
    expect(await findByText('content')).toBeTruthy()
    expect(queryByText(/is ready/)).toBeNull()
  })

  it('dismisses for the year and stays dismissed', async () => {
    const first = await render(<Host />)
    fireEvent.press(await first.findByRole('button', { name: 'Hide' }))
    await waitFor(() => expect(first.queryByText('content')).toBeTruthy())
    expect(first.queryByText(/is ready/)).toBeNull()
    expect(mockStore.get('lyftr.yearReview.dismissed.2026')).toBe('1')
    await first.unmount()
    const again = await render(<Host />)
    await waitFor(() => expect(again.queryByText('content')).toBeTruthy())
    expect(again.queryByText(/is ready/)).toBeNull()
  })

  it('shows when storage cannot be read', async () => {
    mockGetFails = true
    const { findByText } = await render(<Host />)
    expect(await findByText('Your 2026 in Lyftr is ready')).toBeTruthy()
  })

  it('holds the page for the server answer, then shows the banner with the content', async () => {
    mockInfo = null
    const { getByText, rerender, findByText } = await render(<Host />)
    expect(getByText('skeleton')).toBeTruthy()
    mockInfo = { year_review: true }
    await rerender(<Host />)
    expect(await findByText('content')).toBeTruthy()
    expect(await findByText('Your 2026 in Lyftr is ready')).toBeTruthy()
  })

  it('stops waiting on a slow server and shows the page without the banner', async () => {
    jest.useFakeTimers()
    try {
      mockInfo = null
      const { findByText, queryByText, rerender } = await render(<Host />)
      await act(async () => { jest.advanceTimersByTime(BANNER_WAIT_MS + 10) })
      expect(await findByText('content')).toBeTruthy()
      // The answer arriving after the page is drawn must not push it down.
      mockInfo = { year_review: true }
      await rerender(<Host />)
      expect(queryByText(/is ready/)).toBeNull()
    } finally {
      jest.useRealTimers()
    }
  })

  it('does not hold the page outside the season', async () => {
    mockToday = '2026-06-15'
    mockInfo = null
    const { getByText } = await render(<Host />)
    expect(getByText('content')).toBeTruthy()
  })

  it('hides the banner when the count is slower than the wait', async () => {
    jest.useFakeTimers()
    try {
      mockYear.mockImplementationOnce(() => new Promise(() => {}))
      const { findByText, queryByText } = await render(<Host />)
      await act(async () => { jest.advanceTimersByTime(BANNER_WAIT_MS + 10) })
      expect(await findByText('content')).toBeTruthy()
      expect(queryByText(/is ready/)).toBeNull()
    } finally {
      jest.useRealTimers()
    }
  })

  it('shows the banner when a slow count that is enough arrives after the wait', async () => {
    jest.useFakeTimers()
    try {
      let resolve: (v: { workouts: number; eligible: boolean }) => void = () => {}
      mockYear.mockImplementationOnce(() => new Promise((r) => { resolve = r }))
      const { findByText, queryByText } = await render(<Host />)
      await act(async () => { jest.advanceTimersByTime(BANNER_WAIT_MS + 10) })
      expect(await findByText('content')).toBeTruthy()
      expect(queryByText(/is ready/)).toBeNull()
      await act(async () => { resolve({ workouts: 12, eligible: true }) })
      expect(await findByText('Your 2026 in Lyftr is ready')).toBeTruthy()
    } finally {
      jest.useRealTimers()
    }
  })

  it('keeps it hidden when a slow count is zero or fails', async () => {
    jest.useFakeTimers()
    try {
      let resolve: (v: { workouts: number; eligible: boolean }) => void = () => {}
      mockYear.mockImplementationOnce(() => new Promise((r) => { resolve = r }))
      const a = await render(<Host />)
      await act(async () => { jest.advanceTimersByTime(BANNER_WAIT_MS + 10) })
      await act(async () => { resolve({ workouts: 0, eligible: false }) })
      expect(a.queryByText(/is ready/)).toBeNull()
      a.unmount()
      let reject: (e: Error) => void = () => {}
      mockYear.mockImplementationOnce(() => new Promise((_, r) => { reject = r }))
      const b = await render(<Host />)
      await act(async () => { jest.advanceTimersByTime(BANNER_WAIT_MS + 10) })
      await act(async () => { reject(new Error('boom')) })
      expect(b.queryByText(/is ready/)).toBeNull()
    } finally {
      jest.useRealTimers()
    }
  })
})
