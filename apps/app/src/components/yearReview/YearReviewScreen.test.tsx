import { Dimensions, StyleSheet } from 'react-native'
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import type { YearReview } from '@lyftr/shared'

const mockRouter = { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) }
jest.mock('expo-router', () => ({
  router: { back: () => mockRouter.back(), replace: (...a: unknown[]) => mockRouter.replace(...a), canGoBack: () => mockRouter.canGoBack() },
}))
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))
jest.mock('../workouts/BodyHeatMap', () => ({ BodyHeatMap: () => null }))
const mockSheet = jest.fn()
jest.mock('./ShareCardSheet', () => ({
  ShareCardSheet: (p: { open: boolean; kind: string }) => { mockSheet(p); return null },
}), { virtual: true })

import { client, useSettingsStore } from '../../lib/lyftr'
import { YearReviewScreen } from './YearReviewScreen'
import { TotalCard } from './cards'

const review = (over: Partial<YearReview> = {}): YearReview => ({
  year: 2026, min_workouts: 10, eligible: true, workouts: 142, duration_seconds: 424800, volume_lbs: 1284500,
  sets: 2210, reps: 17400, best_week_streak: 11, active_weeks: 44,
  weeks: Array.from({ length: 53 }, (_, i) => i % 4),
  months: Array.from({ length: 12 }, (_, i) => ({ workouts: i + 1, volume_lbs: 1000 * (i + 1) })),
  weekdays: [34, 22, 28, 20, 18, 14, 6],
  hours: Array.from({ length: 24 }, (_, h) => (h === 18 ? 40 : 1)),
  top_exercises: [{ exercise_id: 1, name: 'Bench Press', workouts: 96, sets: 1410 }],
  muscles: [{ muscle: 'chest', sets: 690 }],
  records: { count: 23, top: [{ exercise_id: 2, name: 'Squat', before_lbs: 225, best_lbs: 275, gain_lbs: 50 }] },
  ...over,
})

const mockYear = jest.spyOn(client.statsAPI, 'year')
beforeEach(() => {
  jest.clearAllMocks()
  mockRouter.canGoBack.mockReturnValue(true)
  // The screen waits for real settings (the unit) before drawing any figure.
  useSettingsStore.setState({ loaded: true, loadFailed: false, fetch: jest.fn().mockResolvedValue(undefined) })
})

// Pages are drawn at the pager's measured size; the test renderer never lays out, so say it.
const layOut = async () => {
  const pager = screen.queryByTestId('year-review-pager')
  if (pager) await fireEvent(pager, 'layout', { nativeEvent: { layout: { width: 350, height: 600 } } })
}

describe('YearReviewScreen', () => {
  it('pages through the cards with Next and Previous and announces progress', async () => {
    mockYear.mockResolvedValue(review())
    await render(<YearReviewScreen year={2026} />)
    await screen.findByLabelText('Close').catch(() => null)
    await layOut()
    expect(await screen.findByText(/Your year/)).toBeTruthy()
    expect(screen.getByText('Card 1 of 7')).toBeTruthy()
    expect(screen.getByLabelText('Previous card').props.accessibilityState.disabled).toBe(true)

    await fireEvent.press(screen.getByLabelText('Next card'))
    expect(screen.getByText('Card 2 of 7')).toBeTruthy()
    expect(screen.getByText('142 workouts')).toBeTruthy()

    await fireEvent.press(screen.getByLabelText('Previous card'))
    expect(screen.getByText('Card 1 of 7')).toBeTruthy()
  })

  it('a tap on the right half goes on and on the left half back', async () => {
    mockYear.mockResolvedValue(review())
    await render(<YearReviewScreen year={2026} />)
    await screen.findByLabelText('Close').catch(() => null)
    await layOut()
    await screen.findByText(/Your year/)
    await fireEvent.press(screen.getByTestId('year-page-hello'), { nativeEvent: { pageX: 300 } })
    expect(screen.getByText('Card 2 of 7')).toBeTruthy()
    await fireEvent.press(screen.getByTestId('year-page-howOften'), { nativeEvent: { pageX: 40 } })
    expect(screen.getByText('Card 1 of 7')).toBeTruthy()
  })

  it('says the biggest jump with its reps and day where the server gives them', async () => {
    mockYear.mockResolvedValue(review({ records: { count: 49, top: [{ exercise_id: 2, name: 'Barbell Bench Press - Medium Grip', equipment: 'barbell', before_lbs: 200, before_reps: 3, best_lbs: 245, best_reps: 3, best_day: '2026-12-09', gain_lbs: 45 }] } }))
    await render(<YearReviewScreen year={2026} />)
    await screen.findByLabelText('Close').catch(() => null)
    await layOut()
    await screen.findByText(/Your year/)
    for (let i = 0; i < 4; i++) await fireEvent.press(screen.getByLabelText('Next card'))
    expect(screen.getByText('Barbell Bench Press, 45 lb more')).toBeTruthy()
    expect(screen.getByText('245 × 3')).toBeTruthy()
    expect(screen.getByText('On December 9. It was 200 × 3.')).toBeTruthy()
  })

  it('disables Next on the last card', async () => {
    mockYear.mockResolvedValue(review())
    await render(<YearReviewScreen year={2026} />)
    await screen.findByLabelText('Close').catch(() => null)
    await layOut()
    await screen.findByText(/Your year/)
    for (let i = 0; i < 6; i++) await fireEvent.press(screen.getByLabelText('Next card'))
    expect(screen.getByText('Card 7 of 7')).toBeTruthy()
    expect(screen.getByLabelText('Next card').props.accessibilityState.disabled).toBe(true)
  })

  it('shows the figures on their cards', async () => {
    mockYear.mockResolvedValue(review())
    await render(<YearReviewScreen year={2026} />)
    await screen.findByLabelText('Close').catch(() => null)
    await layOut()
    await screen.findByText(/Your year/)
    await fireEvent.press(screen.getByLabelText('Next card'))
    expect(screen.getByText('Best streak 11 weeks')).toBeTruthy()
    await fireEvent.press(screen.getByLabelText('Next card'))
    expect(screen.getByText('1,284,500 lb')).toBeTruthy()
    expect(screen.getByText('About the weight of 3 jumbo jets.')).toBeTruthy()
    await fireEvent.press(screen.getByLabelText('Next card'))
    expect(screen.getByText('Bench Press')).toBeTruthy()
    await fireEvent.press(screen.getByLabelText('Next card'))
    // The label stands under the number, beside the plate; the two are read as one.
    expect(screen.getByLabelText('23 new bests')).toBeTruthy()
    expect(screen.getByText('Squat, 50 lb more')).toBeTruthy()
    expect(screen.getByText('It was 225 lb.')).toBeTruthy()
    await fireEvent.press(screen.getByLabelText('Next card'))
    expect(screen.getByText('Evening lifter')).toBeTruthy()
    expect(screen.getByText('Most workouts start around 6:00 PM')).toBeTruthy()
  })

  it('opens the share sheet from any page', async () => {
    mockYear.mockResolvedValue(review())
    await render(<YearReviewScreen year={2026} />)
    await screen.findByLabelText('Close').catch(() => null)
    await layOut()
    await screen.findByText(/Your year/)
    await fireEvent.press(screen.getByLabelText('Next card'))
    await fireEvent.press(screen.getByRole('button', { name: 'Share' }))
    expect(mockSheet).toHaveBeenLastCalledWith(expect.objectContaining({ open: true, review: expect.objectContaining({ year: 2026 }) }))
  })

  it('shows the little-data card, with no share, when under the minimum', async () => {
    mockYear.mockResolvedValue(review({ eligible: false, workouts: 4 }))
    await render(<YearReviewScreen year={2026} />)
    await screen.findByLabelText('Close').catch(() => null)
    await layOut()
    expect(await screen.findByText('Your year in review is almost ready')).toBeTruthy()
    expect(screen.getByText(/Log 6 more/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull()
    expect(screen.queryByLabelText('Next card')).toBeNull()
  })

  it('says why a load failed and retries', async () => {
    mockYear.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(review())
    await render(<YearReviewScreen year={2026} />)
    await screen.findByLabelText('Close').catch(() => null)
    await layOut()
    await fireEvent.press(await screen.findByText('Try again'))
    await screen.findByTestId('year-review-pager')
    await layOut()
    expect(await screen.findByText(/Your year/)).toBeTruthy()
    expect(mockYear).toHaveBeenCalledTimes(2)
  })

  it('waits for settings before drawing a figure, so a kg user never sees lbs', async () => {
    useSettingsStore.setState({ loaded: false, loadFailed: false })
    mockYear.mockResolvedValue(review())
    await render(<YearReviewScreen year={2026} />)
    await waitFor(() => expect(mockYear).toHaveBeenCalled())
    expect(screen.queryByTestId('year-review-pager')).toBeNull()
    expect(screen.queryByText('Card 1 of 7')).toBeNull()
  })

  it('draws a long total small enough for a narrow phone, as a browser cannot shrink it', async () => {
    const before = Dimensions.get('window')
    Dimensions.set({ window: { ...before, width: 320 } })
    try {
      await render(<TotalCard review={review() as never} name={null} weightUnit="lbs" />)
      const text = '1,284,500 lb'
      const { fontSize } = StyleSheet.flatten(screen.getByText(text).props.style)
      expect(fontSize * 0.6 * text.length).toBeLessThanOrEqual(288)
    } finally {
      Dimensions.set({ window: before })
    }
  })

  it('offers a retry when the settings could not be read', async () => {
    const fetch = jest.fn().mockResolvedValue(undefined)
    useSettingsStore.setState({ loaded: true, loadFailed: true, fetch })
    mockYear.mockResolvedValue(review())
    await render(<YearReviewScreen year={2026} />)
    await fireEvent.press(await screen.findByText('Try again'))
    expect(fetch).toHaveBeenCalled()
  })

  it('for a finished year, says what a recap needs instead of "log more", in the singular', async () => {
    mockYear.mockResolvedValue(review({ year: 2018, eligible: false, workouts: 1 }))
    await render(<YearReviewScreen year={2018} />)
    expect(await screen.findByText(/You've logged 1 workout in 2018\. A recap needs at least 10 workouts/)).toBeTruthy()
  })

  it('titles the screen with the year the data is for', async () => {
    mockYear.mockResolvedValue(review({ year: 2026 }))
    await render(<YearReviewScreen year={2100} />)
    await layOut()
    expect((await screen.findAllByText('2026')).length).toBeGreaterThan(0)
    expect(screen.queryByText('2100')).toBeNull()
  })

  it('closes back, or to the dashboard when there is no history', async () => {
    mockYear.mockResolvedValue(review())
    await render(<YearReviewScreen year={2026} />)
    await screen.findByLabelText('Close').catch(() => null)
    await layOut()
    await screen.findByText(/Your year/)
    await fireEvent.press(screen.getByLabelText('Close'))
    expect(mockRouter.back).toHaveBeenCalled()
    mockRouter.canGoBack.mockReturnValue(false)
    await fireEvent.press(screen.getByLabelText('Close'))
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'))
  })
})

it('counts no workouts back at someone who has none', async () => {
  mockYear.mockResolvedValue(review({ eligible: false, workouts: 0 }))
  await render(<YearReviewScreen year={2026} />)
  await screen.findByLabelText('Close').catch(() => null)
  await layOut()
  expect(await screen.findByText('Your year starts with one workout.')).toBeTruthy()
  expect(screen.queryByText(/logged 0/)).toBeNull()
})
