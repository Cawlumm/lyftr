import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { daysAgoStr, formatDayInYear, type Exercise, type ExerciseProgress, type ExerciseProgressPoint, type ExerciseSummary, type ExerciseWorkoutEntry, type ServerInfo } from '@lyftr/shared'

const mockPush = jest.fn()
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = require('react')
    useEffect(() => { mockRefocus = cb; cb() }, [cb])
  },
}))
let mockRefocus: (() => void) | null = null
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
let mockInfo: ServerInfo | null = null
jest.mock('../../../lib/lyftr', () => {
  const actual = jest.requireActual('../../../lib/lyftr')
  return { ...actual, useServerInfo: () => mockInfo }
})

import { client, useAuthStore, useServerStore } from '../../../lib/lyftr'
import { freeAccount } from '../../../testing/freeAccount'
import { HistorySection } from './HistorySection'

const exercise: Exercise = {
  id: 7, name: 'Landmine Press', muscle_group: 'shoulders', secondary_muscles: [],
  category: 'strength', equipment: 'barbell', description: '',
}
const LIST = '/workouts/exercise/7/workouts'
const at = (daysAgo: number) => `${daysAgoStr(daysAgo)}T12:00:00Z`

const entry = (id: number, daysAgo: number, over: Partial<ExerciseWorkoutEntry> = {}): ExerciseWorkoutEntry => ({
  workout_id: id, name: 'Push A', started_at: at(daysAgo), tz_offset_minutes: 0, is_record: false,
  sets: [{ weight: 95, reps: 10 }, { weight: 105, reps: 8 }, { weight: 115, reps: 8 }], ...over,
})
const point = (id: number, daysAgo: number, est: number, over: Partial<ExerciseProgressPoint> = {}): ExerciseProgressPoint => ({
  workout_id: id, name: 'Push A', started_at: at(daysAgo), tz_offset_minutes: 0, sets: [{ weight: 100, reps: 8 }],
  est_1rm: est, max_weight: est - 30, volume: est * 10, best_reps: 8, total_reps: 24, max_added: 0,
  is_record: false, count: 1, ...over,
})
const records = (over: Partial<ExerciseSummary['records'][number]>[] = []): ExerciseSummary['records'] =>
  [1, 3, 5, 8, 10, 12].map((reps, i) => ({ reps, weight: null, workout_id: null, started_at: null, is_new: false, ...(over[i] ?? {}) }))

const full = (over: Partial<ExerciseSummary> = {}): ExerciseSummary => ({
  workouts: 12, bodyweight: false, last: entry(31, 7, { is_record: true }),
  best_set: { weight: 115, reps: 8, workout_id: 31, started_at: at(7), tz_offset_minutes: 0 },
  est_1rm: 146, bodyweight_records: null,
  records: records([{ weight: 140, workout_id: 3, started_at: at(30) }, {}, {}, { weight: 115, workout_id: 31, started_at: at(7), tz_offset_minutes: 0, is_new: true }]),
  recent: [entry(31, 7, { is_record: true }), entry(30, 11), entry(29, 15)],
  record_workout_ids: [31],
  range_counts: { '30': 3, '90': 8, '365': 12, all: 12 },
  ...over,
})
const bodyweight = (): ExerciseSummary => full({
  bodyweight: true, est_1rm: null, records: [],
  last: entry(31, 7, { sets: [{ weight: 0, reps: 12 }, { weight: 0, reps: 10 }] }),
  best_set: { weight: 0, reps: 12, workout_id: 31, started_at: at(7), tz_offset_minutes: 0 },
  bodyweight_records: {
    best_reps: { value: 12, workout_id: 31, started_at: at(7), tz_offset_minutes: 0, is_new: true },
    best_total_reps: { value: 38, workout_id: 31, started_at: at(7), tz_offset_minutes: 0, is_new: false },
    max_added: null,
  },
  recent: [entry(31, 7, { sets: [{ weight: 0, reps: 12 }, { weight: 0, reps: 10 }] })],
})
const progress = (over: Partial<ExerciseProgress> = {}): ExerciseProgress => ({
  bucket: 'workout', last_started_at: at(7),
  points: [point(1, 60, 130), point(2, 40, 138), point(31, 7, 146, { is_record: true })], ...over,
})

const setup = async (summary: ExerciseSummary, prog: ExerciseProgress = progress()) => {
  const getSummary = jest.spyOn(client.exerciseAPI, 'getSummary').mockResolvedValue(summary)
  const getProgress = jest.spyOn(client.exerciseAPI, 'getProgress').mockResolvedValue(prog)
  await render(<HistorySection exercise={exercise} unit="lbs" listHref={LIST} />)
  return { getSummary, getProgress }
}

beforeEach(() => {
  mockInfo = { exercise_history: true } as ServerInfo
  mockPush.mockReset()
})
afterEach(() => { jest.restoreAllMocks() })

describe('HistorySection', () => {
  describe('with workouts', () => {
    it('shows the best, every time as plates, how it moved and the reps table', async () => {
      const { getProgress } = await setup(full())
      expect(await screen.findByLabelText(/^Your best, .*: 115 lb, 8 reps\. Open that workout$/)).toBeTruthy()
      expect(screen.getByLabelText(/^Last time, .*, Push A, Best\. 95 lb, 10 reps; 105 lb, 8 reps; 115 lb, 8 reps, your best\. Open/)).toBeTruthy()
      // One plate is the best ever, in the one workout that holds it.
      expect(screen.getAllByTestId('set-plate-best', { includeHiddenElements: true })).toHaveLength(1)
      expect(screen.getAllByTestId('set-plate', { includeHiddenElements: true })).toHaveLength(8)

      expect(screen.getByText('How it moved')).toBeTruthy()
      await waitFor(() => expect(getProgress).toHaveBeenCalledWith(7, 30))
      expect(await screen.findByText(/^Up 16 lb since /)).toBeTruthy()

      expect(screen.getByText('Heaviest for each number of reps')).toBeTruthy()
      expect(screen.getByLabelText(/^8 reps: 115 lb.*, New$/)).toBeTruthy()
      expect(screen.getAllByText('New')).toHaveLength(1)
      expect(screen.getAllByText('–').length).toBe(4)
      expect(screen.getByText('All 12')).toBeTruthy()
    })

    it('offers the metric chips and the range control, and refetches for a range', async () => {
      const { getProgress } = await setup(full())
      await screen.findByText(/^Up 16 lb since /)
      for (const name of ['Est. max', 'Heaviest', 'Volume']) expect(screen.getByRole('radio', { name })).toBeTruthy()
      expect(screen.getByRole('radio', { name: 'Est. max' })).toBeChecked()
      await fireEvent.press(screen.getByRole('radio', { name: 'Volume' }))
      expect(screen.queryByText('The most you could likely lift once, worked out from your best set.')).toBeNull()
      expect(screen.getByText('Weight × reps for every set, added up.')).toBeTruthy()
      await fireEvent.press(screen.getByRole('button', { name: 'Year' }))
      await waitFor(() => expect(getProgress).toHaveBeenCalledWith(7, 365))
    })

    it('links See all to the list page and a row to its workout', async () => {
      await setup(full())
      await fireEvent.press(await screen.findByLabelText('See all 12 workouts'))
      expect(mockPush).toHaveBeenCalledWith(LIST)
      await fireEvent.press(screen.getByLabelText(/^Last time, /))
      expect(mockPush).toHaveBeenCalledWith('/workouts/31')
    })

    it('keeps the way to the list by month when every workout is already shown', async () => {
      await setup(full({ workouts: 3, range_counts: { '30': 3, '90': 3, '365': 3, all: 3 } }))
      expect(await screen.findByText('All 3')).toBeTruthy()
    })
  })

  describe('exactly one workout', () => {
    it('shows the placeholder instead of chips, chart and range, and asks for no progress', async () => {
      const one = entry(31, 0)
      const { getProgress } = await setup(full({
        workouts: 1, last: one, recent: [one], range_counts: { '30': 1, '90': 1, '365': 1, all: 1 },
        records: records([{}, {}, {}, { weight: 115, workout_id: 31, started_at: at(0), tz_offset_minutes: 0 }]),
      }))
      expect(await screen.findByText('One more workout and your chart appears')).toBeTruthy()
      expect(screen.getByText('You need two to see a trend.')).toBeTruthy()
      expect(screen.getByLabelText(/^Last time, Today/)).toBeTruthy()
      expect(screen.getByText('All 1')).toBeTruthy()
      expect(screen.queryByRole('radio', { name: 'Heaviest' })).toBeNull()
      expect(screen.queryByText('3 months')).toBeNull()
      expect(getProgress).not.toHaveBeenCalled()
    })
  })

  describe('never done', () => {
    const empty = () => full({ workouts: 0, last: null, best_set: null, est_1rm: null, recent: [], records: records(), range_counts: { '30': 0, '90': 0, '365': 0, all: 0 } })

    it('shows nothing at all: the page goes straight to how it is done', async () => {
      const { getProgress } = await setup(empty())
      await waitFor(() => expect(screen.queryByLabelText('Loading your history')).toBeNull())
      expect(screen.toJSON()).toBeNull()
      expect(getProgress).not.toHaveBeenCalled()
    })
  })

  describe('bodyweight', () => {
    it('charts reps: its own metrics, tiles, records and the no-weight note', async () => {
      const { getProgress } = await setup(bodyweight(), progress({
        points: [point(1, 60, 0, { best_reps: 9, total_reps: 27 }), point(31, 7, 0, { best_reps: 12, total_reps: 38, is_record: true })],
      }))
      expect(await screen.findByLabelText(/^Last time, .*12 reps, your best; 10 reps\./)).toBeTruthy()
      expect(screen.getByLabelText(/^Most total: 38 reps/)).toBeTruthy()
      await waitFor(() => expect(getProgress).toHaveBeenCalled())
      for (const name of ['Best set', 'Total reps', 'Added']) expect(await screen.findByRole('radio', { name })).toBeTruthy()
      expect(screen.queryByRole('radio', { name: 'Est. max' })).toBeNull()
      expect(screen.getByText(/^Up 3 reps since /)).toBeTruthy()
      expect(screen.getByText('No weight logged, so we track reps instead.')).toBeTruthy()
      expect(screen.getByText('Your best reps and added weight')).toBeTruthy()
      expect(screen.getByText('Heaviest added')).toBeTruthy()
    })

    it('drops the no-weight note once added weight has been logged', async () => {
      const bw = bodyweight()
      await setup({ ...bw, bodyweight_records: { ...bw.bodyweight_records!, max_added: { value: 25, workout_id: 31, started_at: at(7), tz_offset_minutes: 0, is_new: false } } })
      expect(await screen.findByText('+25 lb')).toBeTruthy()
      expect(screen.queryByText('No weight logged, so we track reps instead.')).toBeNull()
    })

    it('says nothing about weight for a weighted exercise', async () => {
      await setup(full())
      await screen.findByText(/^Up 16 lb since /)
      expect(screen.queryByText('No weight logged, so we track reps instead.')).toBeNull()
    })
  })

  describe('days from another year', () => {
    it('says each weight once, at the most reps it was lifted for', async () => {
      await setup(full({ records: records([
        { weight: 90, workout_id: 3, started_at: at(30) }, { weight: 90, workout_id: 3, started_at: at(30) },
        { weight: 90, workout_id: 3, started_at: at(30) }, { weight: 70, workout_id: 3, started_at: at(30) },
        { weight: 70, workout_id: 3, started_at: at(30) },
      ]) }))
      expect(await screen.findByLabelText(/^5 reps: 90 lb/)).toBeTruthy()
      expect(screen.getByLabelText(/^10 reps: 70 lb/)).toBeTruthy()
      for (const gone of [/^1 rep:/, /^3 reps:/, /^8 reps:/]) expect(screen.queryByLabelText(gone)).toBeNull()
      expect(screen.getByLabelText('12 reps: Not yet')).toBeTruthy()
    })

    it('say their year on records and rows', async () => {
      const old = '2024-10-12T12:00:00Z'
      await setup(full({
        records: records([{ weight: 140, workout_id: 3, started_at: old, tz_offset_minutes: 0 }]),
        recent: [entry(31, 7), entry(3, 0, { started_at: old, name: 'Old day' })],
      }))
      expect(await screen.findByLabelText('1 rep: 140 lb, Oct 12, 2024')).toBeTruthy()
      expect(screen.getAllByText('Oct 12, 2024').length).toBeGreaterThan(0)
    })
  })

  describe('a range', () => {
    const sparse = (): ExerciseSummary => full({ range_counts: { '30': 0, '90': 3, '365': 12, all: 12 } })

    it('with no workouts says so, names the last one, and Show all switches to All', async () => {
      const { getProgress } = await setup(sparse())
      await screen.findByText(/^Up 16 lb since /)
      await fireEvent.press(screen.getByRole('button', { name: 'Month' }))
      expect(await screen.findByText('Nothing in the last month')).toBeTruthy()
      expect(screen.getByText(/^Last done /)).toBeTruthy()
      expect(screen.queryByTestId('progress-chart')).toBeNull()
      await fireEvent.press(screen.getByRole('button', { name: 'Show all' }))
      await waitFor(() => expect(getProgress).toHaveBeenLastCalledWith(7, undefined))
      expect(screen.queryByText('Nothing in the last month')).toBeNull()
    })

    it('with one workout shows its value, no chart, and Show all switches to All', async () => {
      const summary = full({ range_counts: { '30': 1, '90': 8, '365': 12, all: 12 } })
      const { getProgress } = await setup(summary)
      await screen.findByText(/^Up 16 lb since /)
      getProgress.mockResolvedValue(progress({ points: [point(31, 7, 146)] }))
      await fireEvent.press(screen.getByRole('button', { name: 'Month' }))
      expect(await screen.findByText('Only one workout in this range')).toBeTruthy()
      expect(screen.getByText('146 lb')).toBeTruthy()
      expect(screen.queryByTestId('progress-chart')).toBeNull()
      getProgress.mockResolvedValue(progress())
      await fireEvent.press(screen.getByRole('button', { name: 'Show all' }))
      await waitFor(() => expect(getProgress).toHaveBeenLastCalledWith(7, undefined))
      expect(await screen.findByTestId('progress-chart')).toBeTruthy()
    })

    it('opens on the smallest range that has two workouts', async () => {
      const { getProgress } = await setup(full({ range_counts: { '30': 1, '90': 1, '365': 5, all: 5 } }))
      await waitFor(() => expect(getProgress).toHaveBeenCalledWith(7, 365))
    })
  })

  describe('without Pro', () => {
    const before = useServerStore.getState().serverUrl
    beforeEach(freeAccount)
    afterEach(() => { useServerStore.setState({ serverUrl: before }); useAuthStore.setState({ user: null }) })

    it('goes back three months: a longer look opens the Pro page', async () => {
      const { getProgress } = await setup(full({ range_counts: { '30': 0, '90': 1, '365': 12, all: 12 } }))
      // By itself it would open on the year.
      expect(await screen.findByText('Only one workout in this range')).toBeTruthy()
      expect(getProgress.mock.calls.every(([, days]) => days === 90)).toBe(true)
      for (const name of ['Year, Pro', 'All, Pro', 'Show all, Pro']) {
        mockPush.mockClear()
        await fireEvent.press(screen.getByRole('button', { name }))
        expect(mockPush).toHaveBeenCalledWith('/pro?from=chart')
      }
      expect(getProgress.mock.calls.every(([, days]) => days === 90)).toBe(true)
      // Records are whole.
      expect(screen.getAllByText(/140/).length).toBeGreaterThan(0)
    })
  })

  describe('ranges and focus', () => {
    it('shows loading, not the previous range, while a new range is in flight', async () => {
      const { getProgress } = await setup(full())
      await screen.findByText(/^Up 16 lb since /)
      expect(screen.getByTestId('progress-chart')).toBeTruthy()
      getProgress.mockReturnValue(new Promise(() => {}))
      await fireEvent.press(screen.getByRole('button', { name: 'Year' }))
      expect(screen.queryByTestId('progress-chart')).toBeNull()
      expect(screen.queryByText(/^Up 16 lb since /)).toBeNull()
    })

    it('refetches the summary on refocus without a skeleton, so a new workout replaces the empty card', async () => {
      const empty = full({ workouts: 0, last: null, best_set: null, est_1rm: null, recent: [], records: records(), range_counts: { '30': 0, '90': 0, '365': 0, all: 0 } })
      const { getSummary } = await setup(empty)
      await waitFor(() => expect(getSummary).toHaveBeenCalled())
      expect(screen.queryByText('Every time')).toBeNull()
      getSummary.mockResolvedValue(full())
      await act(async () => { mockRefocus?.() })
      expect(await screen.findByLabelText(/^Last time, /)).toBeTruthy()
      expect(getSummary).toHaveBeenCalledTimes(2)
    })

    it('keeps the old content while a refocus refetch is in flight', async () => {
      const { getSummary } = await setup(full())
      await screen.findByLabelText(/^Last time, /)
      getSummary.mockReturnValue(new Promise(() => {}))
      await act(async () => { mockRefocus?.() })
      expect(screen.getByLabelText(/^Last time, /)).toBeTruthy()
    })
  })

  describe('bucketed points', () => {
    it('says one point per week', async () => {
      await setup(full(), progress({ bucket: 'week' }))
      expect(await screen.findByText('One point per week')).toBeTruthy()
      expect(screen.queryByText('Slide along the line to load that day')).toBeNull()
    })

    it('says one point per month', async () => {
      await setup(full(), progress({ bucket: 'month' }))
      expect(await screen.findByText('One point per month')).toBeTruthy()
    })

    it('says what the line does when each point is a workout', async () => {
      await setup(full())
      expect(await screen.findByText('Slide along the line to load that day')).toBeTruthy()
    })
  })

  describe('a session pointed at', () => {
    const tap = async (i: number) => {
      fireEvent(await screen.findByTestId('progress-chart'), 'layout', { nativeEvent: { layout: { width: 350, height: 176, x: 0, y: 0 } } })
      await fireEvent.press(await screen.findByTestId(`chart-point-${i}`, { includeHiddenElements: true }))
    }

    it('puts its best set on the bar at the top, with its day, and opens that workout', async () => {
      await setup(full(), progress({ points: [point(1, 60, 130, { sets: [{ weight: 90, reps: 10 }, { weight: 95, reps: 8 }] }), point(31, 7, 146)] }))
      await tap(0)
      expect(screen.getByText('95 × 8')).toBeTruthy()
      expect(screen.queryByText(/^Your best, /)).toBeNull()
      expect(screen.getByText(/: 130 lb$/)).toBeTruthy()
      await fireEvent.press(screen.getByTestId('best-set'))
      expect(mockPush).toHaveBeenCalledWith('/workouts/1')
      // The same dot again: back to the best.
      await tap(0)
      expect(screen.getByText('115 × 8')).toBeTruthy()
      expect(screen.getByText(/^Your best, /)).toBeTruthy()
    })

    it('goes back to the best with another range', async () => {
      await setup(full())
      await tap(0)
      expect(screen.queryByText(/^Your best, /)).toBeNull()
      await fireEvent.press(screen.getByRole('button', { name: 'Year' }))
      expect(await screen.findByText(/^Your best, /)).toBeTruthy()
    })

    it('names a week with its workout count, and has no one workout to open', async () => {
      await setup(full(), progress({ bucket: 'week', points: [point(1, 60, 130, { count: 3, bucket_day: '2026-10-19' }), point(31, 7, 146)] }))
      await tap(0)
      // The year is named once it is another one, so the day is written as the app writes it today.
      const week = `Week of ${formatDayInYear('2026-10-19')}, 3 workouts`
      expect(screen.getByText(week)).toBeTruthy()
      expect(screen.getByText(`${week}: 130 lb`)).toBeTruthy()
      expect(screen.getByTestId('best-set').props.accessibilityLabel).not.toMatch(/Open that workout/)
    })
  })

  it('writes an estimate without a tenth it does not know', async () => {
    await setup(full(), progress({ points: [point(1, 60, 130.4), point(31, 7, 146.3)] }))
    expect(await screen.findByText(/^Up 16 lb since /)).toBeTruthy()
  })

  it('one record is one line, not a table of dashes', async () => {
    await setup(full({ records: records([{}, {}, {}, { weight: 115, workout_id: 31, started_at: at(7), tz_offset_minutes: 0, is_new: true }]) }))
    expect(await screen.findByTestId('record-line')).toBeTruthy()
    expect(screen.getByLabelText(/^8 reps: 115 lb.*, New$/)).toBeTruthy()
    expect(screen.queryByText('–')).toBeNull()
  })

  describe('failures and servers', () => {
    it('shows an error inside the block with a retry that loads again', async () => {
      const getSummary = jest.spyOn(client.exerciseAPI, 'getSummary').mockRejectedValueOnce(new Error('boom')).mockResolvedValue(full())
      jest.spyOn(client.exerciseAPI, 'getProgress').mockResolvedValue(progress())
      await render(<HistorySection exercise={exercise} unit="lbs" listHref={LIST} />)
      expect(await screen.findByText("Couldn't load your history")).toBeTruthy()
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }))
      expect(await screen.findByLabelText(/^Last time, /)).toBeTruthy()
      expect(getSummary).toHaveBeenCalledTimes(2)
    })

    it('keeps the range control when a range fails, so another range can be chosen', async () => {
      await setup(full())
      const getProgress = jest.spyOn(client.exerciseAPI, 'getProgress').mockRejectedValue(new Error('boom'))
      await fireEvent.press(await screen.findByRole('button', { name: 'Year' }))
      expect(await screen.findByText("Couldn't load your history")).toBeTruthy()
      getProgress.mockResolvedValue(progress())
      await fireEvent.press(screen.getByRole('button', { name: 'All' }))
      await waitFor(() => expect(getProgress).toHaveBeenLastCalledWith(7, undefined))
      expect(await screen.findByText(/^Up 16 lb since /)).toBeTruthy()
    })

    it('shows an error, not the old cards, when the summary says the exercise is not found', async () => {
      mockInfo = null
      const err = { response: { status: 404, data: { code: 'EXERCISE_NOT_FOUND', error: 'not found' } } }
      jest.spyOn(client.exerciseAPI, 'getSummary').mockRejectedValue(err)
      await render(<HistorySection exercise={exercise} unit="lbs" listHref={LIST} />)
      expect(await screen.findByText("Couldn't load your history")).toBeTruthy()
      expect(screen.queryByText('Personal best')).toBeNull()
    })

    it('with unknown server info tries the new endpoints and uses them when they answer', async () => {
      mockInfo = null
      const getSummary = jest.spyOn(client.exerciseAPI, 'getSummary').mockResolvedValue(full())
      jest.spyOn(client.exerciseAPI, 'getProgress').mockResolvedValue(progress())
      await render(<HistorySection exercise={exercise} unit="lbs" listHref={LIST} />)
      expect(await screen.findByLabelText(/^Last time, /)).toBeTruthy()
      expect(getSummary).toHaveBeenCalledTimes(1)
    })

    it('with unknown server info falls back to the old cards on a bare 404 (an older server)', async () => {
      mockInfo = null
      jest.spyOn(client.exerciseAPI, 'getSummary').mockRejectedValue({ response: { status: 404, data: '404 page not found' } })
      jest.spyOn(client.exerciseAPI, 'getPRs').mockResolvedValue({ weight: 135, reps: 5, estimated_1rm: 158, date: '2026-10-01T10:00:00Z' } as never)
      jest.spyOn(client.exerciseAPI, 'getHistory').mockResolvedValue([])
      await render(<HistorySection exercise={exercise} unit="lbs" listHref={LIST} />)
      expect(await screen.findByText('Personal best')).toBeTruthy()
    })

    it('with unknown server info and a network failure shows the error with retry, not a skeleton', async () => {
      mockInfo = null
      jest.spyOn(client.exerciseAPI, 'getSummary').mockRejectedValue(new Error('Network Error'))
      await render(<HistorySection exercise={exercise} unit="lbs" listHref={LIST} />)
      expect(await screen.findByText("Couldn't load your history")).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
    })

    it('falls back to the old cards when the server lacks the history endpoints', async () => {
      mockInfo = {} as ServerInfo
      const getSummary = jest.spyOn(client.exerciseAPI, 'getSummary')
      jest.spyOn(client.exerciseAPI, 'getPRs').mockResolvedValue({ weight: 135, reps: 5, estimated_1rm: 158, date: '2026-10-01T10:00:00Z' } as never)
      jest.spyOn(client.exerciseAPI, 'getHistory').mockResolvedValue([])
      await render(<HistorySection exercise={exercise} unit="lbs" listHref={LIST} />)
      expect(await screen.findByText('Personal best')).toBeTruthy()
      expect(getSummary).not.toHaveBeenCalled()
      expect(screen.queryByText('How it moved')).toBeNull()
    })
  })
})
