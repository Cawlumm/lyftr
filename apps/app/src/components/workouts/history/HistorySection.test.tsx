import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { daysAgoStr, type Exercise, type ExerciseProgress, type ExerciseProgressPoint, type ExerciseSummary, type ExerciseWorkoutEntry, type ServerInfo } from '@lyftr/shared'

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

import { client, useWorkoutSession } from '../../../lib/lyftr'
import { HistorySection } from './HistorySection'
import { PickedBar } from './ProgressCard'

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
  useWorkoutSession.setState({ session: null } as never)
})
afterEach(() => { jest.restoreAllMocks() })

describe('HistorySection', () => {
  describe('with workouts', () => {
    it('shows last time, the tiles, progress, records and recent workouts', async () => {
      const { getProgress } = await setup(full())
      expect(await screen.findByText('Last time · 7 days ago')).toBeTruthy()
      expect(screen.getAllByText('95 × 10 · 105 × 8 · 115 × 8').length).toBeGreaterThan(0)
      expect(screen.getByText('Best set')).toBeTruthy()
      expect(screen.getByText('115 × 8')).toBeTruthy()
      expect(screen.getByText('Best est. max')).toBeTruthy()
      expect(screen.getAllByText('Est. max')).toHaveLength(1)
      expect(screen.getAllByText('146 lb').length).toBeGreaterThanOrEqual(2)
      expect(screen.getByLabelText('Workouts: 12')).toBeTruthy()

      expect(screen.getByText('Your progress')).toBeTruthy()
      await waitFor(() => expect(getProgress).toHaveBeenCalledWith(7, 30))
      expect(await screen.findByText('Up 12%')).toBeTruthy()
      expect(screen.getByText(/^\+16 lb since /)).toBeTruthy()

      expect(screen.getByText('Personal records')).toBeTruthy()
      expect(screen.getByLabelText(/^8 reps: 115 lb.*, New$/)).toBeTruthy()
      expect(screen.getAllByText('New')).toHaveLength(1)
      expect(screen.queryByText(/· new/)).toBeNull()
      expect(screen.getAllByText('Not yet').length).toBe(4)
      expect(screen.getByText('Recent workouts')).toBeTruthy()
      expect(screen.getByText('12 in total')).toBeTruthy()
      expect(screen.getAllByText('Record').length).toBeGreaterThan(0)
    })

    it('offers the metric chips and the range control, and refetches for a range', async () => {
      const { getProgress } = await setup(full())
      await screen.findByText('Up 12%')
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
      await fireEvent.press(await screen.findByText('See all 12 workouts'))
      expect(mockPush).toHaveBeenCalledWith(LIST)
      await fireEvent.press(screen.getByLabelText(/^Last time · 7 days ago/))
      expect(mockPush).toHaveBeenCalledWith('/workouts/31')
    })

    it('has no See all when every workout is already shown', async () => {
      await setup(full({ workouts: 3, range_counts: { '30': 3, '90': 3, '365': 3, all: 3 } }))
      await screen.findByText('Recent workouts')
      expect(screen.queryByText(/See all/)).toBeNull()
      expect(screen.getByText('3 in total')).toBeTruthy()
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
      expect(screen.getByText('Last time · today')).toBeTruthy()
      expect(screen.getByText('1 so far')).toBeTruthy()
      expect(screen.queryByRole('radio', { name: 'Heaviest' })).toBeNull()
      expect(screen.queryByText('3 months')).toBeNull()
      expect(getProgress).not.toHaveBeenCalled()
    })
  })

  describe('never done', () => {
    const empty = () => full({ workouts: 0, last: null, best_set: null, est_1rm: null, recent: [], records: records(), range_counts: { '30': 0, '90': 0, '365': 0, all: 0 } })

    it('shows the one empty card and nothing else', async () => {
      const { getProgress } = await setup(empty())
      expect(await screen.findByText('Your progress starts here')).toBeTruthy()
      expect(screen.getByText('Do this exercise in a workout. Your chart, records and past workouts will show up here.')).toBeTruthy()
      expect(screen.queryByText('Personal records')).toBeNull()
      expect(screen.queryByText(/Last time/)).toBeNull()
      expect(getProgress).not.toHaveBeenCalled()
    })

    it('starts a workout with the exercise when none is running', async () => {
      await setup(empty())
      await fireEvent.press(await screen.findByRole('button', { name: 'Start a workout with it' }))
      const s = useWorkoutSession.getState().session
      expect(s?.exercises.map((e) => e.exercise_id)).toEqual([7])
      expect(mockPush).toHaveBeenCalledWith('/workouts/active')
    })

    it('adds it to the running workout and opens it', async () => {
      useWorkoutSession.getState().startSession('W', [])
      await setup(empty())
      await fireEvent.press(await screen.findByRole('button', { name: 'Add it to your workout' }))
      expect(useWorkoutSession.getState().session?.exercises.map((e) => e.exercise_id)).toEqual([7])
      expect(mockPush).toHaveBeenCalledWith('/workouts/active')
    })

    it('only goes to the workout when it already has the exercise', async () => {
      useWorkoutSession.getState().startSession('W', [{ exercise_id: 7, exercise, notes: '', sets: [] }])
      await setup(empty())
      await fireEvent.press(await screen.findByRole('button', { name: 'Go to your workout' }))
      expect(useWorkoutSession.getState().session?.exercises).toHaveLength(1)
      expect(mockPush).toHaveBeenCalledWith('/workouts/active')
    })
  })

  describe('bodyweight', () => {
    it('charts reps: its own metrics, tiles, records and the no-weight note', async () => {
      const { getProgress } = await setup(bodyweight(), progress({
        points: [point(1, 60, 0, { best_reps: 9, total_reps: 27 }), point(31, 7, 0, { best_reps: 12, total_reps: 38, is_record: true })],
      }))
      expect(await screen.findByText('Last time · 7 days ago')).toBeTruthy()
      expect(screen.getAllByText('12 · 10 reps').length).toBeGreaterThanOrEqual(2)
      expect(screen.getAllByText('12 reps').length).toBeGreaterThan(0)
      expect(screen.getByLabelText('Best workout: 38 reps')).toBeTruthy()
      await waitFor(() => expect(getProgress).toHaveBeenCalled())
      for (const name of ['Best set', 'Total reps', 'Added']) expect(await screen.findByRole('radio', { name })).toBeTruthy()
      expect(screen.queryByRole('radio', { name: 'Est. max' })).toBeNull()
      expect(screen.getByText('+3 reps')).toBeTruthy()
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
      await screen.findByText('Up 12%')
      expect(screen.queryByText('No weight logged, so we track reps instead.')).toBeNull()
    })
  })

  describe('days from another year', () => {
    it('say their year on records and rows', async () => {
      const old = '2024-10-12T12:00:00Z'
      await setup(full({
        records: records([{ weight: 140, workout_id: 3, started_at: old, tz_offset_minutes: 0 }]),
        recent: [entry(31, 7), entry(3, 0, { started_at: old, name: 'Old day' })],
      }))
      expect(await screen.findByLabelText('1 rep: 140 lb, Oct 12, 2024')).toBeTruthy()
      expect(screen.getByText('2024')).toBeTruthy()
    })
  })

  describe('a range', () => {
    const sparse = (): ExerciseSummary => full({ range_counts: { '30': 0, '90': 3, '365': 12, all: 12 } })

    it('with no workouts says so, names the last one, and Show all switches to All', async () => {
      const { getProgress } = await setup(sparse())
      await screen.findByText('Up 12%')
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
      await screen.findByText('Up 12%')
      getProgress.mockResolvedValue(progress({ points: [point(31, 7, 146)] }))
      await fireEvent.press(screen.getByRole('button', { name: 'Month' }))
      expect(await screen.findByText('Only one workout in this range')).toBeTruthy()
      expect(screen.getAllByText('146 lb').length).toBeGreaterThanOrEqual(2)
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

  describe('ranges and focus', () => {
    it('shows loading, not the previous range, while a new range is in flight', async () => {
      const { getProgress } = await setup(full())
      await screen.findByText('Up 12%')
      expect(screen.getByTestId('progress-chart')).toBeTruthy()
      getProgress.mockReturnValue(new Promise(() => {}))
      await fireEvent.press(screen.getByRole('button', { name: 'Year' }))
      expect(screen.queryByTestId('progress-chart')).toBeNull()
      expect(screen.queryByText('Up 12%')).toBeNull()
    })

    it('refetches the summary on refocus without a skeleton, so a new workout replaces the empty card', async () => {
      const empty = full({ workouts: 0, last: null, best_set: null, est_1rm: null, recent: [], records: records(), range_counts: { '30': 0, '90': 0, '365': 0, all: 0 } })
      const { getSummary } = await setup(empty)
      expect(await screen.findByText('Your progress starts here')).toBeTruthy()
      getSummary.mockResolvedValue(full())
      await act(async () => { mockRefocus?.() })
      expect(await screen.findByText('Last time · 7 days ago')).toBeTruthy()
      expect(getSummary).toHaveBeenCalledTimes(2)
    })

    it('keeps the old content while a refocus refetch is in flight', async () => {
      const { getSummary } = await setup(full())
      await screen.findByText('Last time · 7 days ago')
      getSummary.mockReturnValue(new Promise(() => {}))
      await act(async () => { mockRefocus?.() })
      expect(screen.getByText('Last time · 7 days ago')).toBeTruthy()
    })
  })

  describe('bucketed points', () => {
    it('says one point per week', async () => {
      await setup(full(), progress({ bucket: 'week' }))
      expect(await screen.findByText('One point per week')).toBeTruthy()
      expect(screen.queryByText('Tap a point to see that workout')).toBeNull()
    })

    it('says one point per month', async () => {
      await setup(full(), progress({ bucket: 'month' }))
      expect(await screen.findByText('One point per month')).toBeTruthy()
    })

    it('hints at tapping a point when each point is a workout', async () => {
      await setup(full())
      expect(await screen.findByText('Tap a point to see that workout')).toBeTruthy()
    })
  })

  describe('picked workout bar', () => {
    const p = point(31, 7, 146, { name: 'Upper', sets: [{ weight: 90, reps: 10 }, { weight: 95, reps: 8 }] })
    const s = { point: p, value: 146 }
    const metric = { id: 'est_1rm', kind: 'weight', labelKey: '', helpKey: '', value: () => 146 } as never
    // The jest preset reports a font scale of 2; a phone at its default is 1.
    const fontScale = (n: number) => {
      const RN = require('react-native')
      jest.spyOn(RN, 'useWindowDimensions').mockReturnValue({ width: 390, height: 844, scale: 2, fontScale: n })
    }
    beforeEach(() => fontScale(1))

    it('shows the date, workout and value with its sets and opens that workout', async () => {
      await render(<PickedBar point={s} metric={metric} unit="lbs" bodyweight={false} bucket="workout" />)
      // The name is its own text, so a long one is what gets cut on a narrow screen, never the value.
      expect(screen.getByText('Upper')).toBeTruthy()
      expect(screen.getByText('· 146 lb')).toBeTruthy()
      expect(screen.getByText('90 × 10 · 95 × 8')).toBeTruthy()
      await fireEvent.press(screen.getByText('Open'))
      expect(mockPush).toHaveBeenCalledWith('/workouts/31')
    })

    it('gives the name its own line at a large font scale, so it is not cut to nothing', async () => {
      fontScale(2)
      await render(<PickedBar point={s} metric={metric} unit="lbs" bodyweight={false} bucket="workout" />)
      expect(screen.getByText(/ · 146 lb$/)).toBeTruthy()
      expect(screen.getByText('Upper')).toBeTruthy()
    })

    it('names a week with its workout count and has no Open', async () => {
      const week = { point: { ...p, count: 3, bucket_day: '2026-10-19' }, value: 146 }
      await render(<PickedBar point={week} metric={metric} unit="lbs" bodyweight={false} bucket="week" />)
      expect(screen.getByText('Week of Oct 19 · 146 lb')).toBeTruthy()
      expect(screen.getByText('3 workouts')).toBeTruthy()
      expect(screen.queryByText('Open')).toBeNull()
    })
  })

  describe('failures and servers', () => {
    it('shows an error inside the block with a retry that loads again', async () => {
      const getSummary = jest.spyOn(client.exerciseAPI, 'getSummary').mockRejectedValueOnce(new Error('boom')).mockResolvedValue(full())
      jest.spyOn(client.exerciseAPI, 'getProgress').mockResolvedValue(progress())
      await render(<HistorySection exercise={exercise} unit="lbs" listHref={LIST} />)
      expect(await screen.findByText("Couldn't load your history")).toBeTruthy()
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }))
      expect(await screen.findByText('Last time · 7 days ago')).toBeTruthy()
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
      expect(await screen.findByText('Up 12%')).toBeTruthy()
    })

    it('shows an error, not the old cards, when the summary says the exercise is not found', async () => {
      mockInfo = null
      const err = { response: { status: 404, data: { code: 'EXERCISE_NOT_FOUND', error: 'not found' } } }
      jest.spyOn(client.exerciseAPI, 'getSummary').mockRejectedValue(err)
      await render(<HistorySection exercise={exercise} unit="lbs" listHref={LIST} />)
      expect(await screen.findByText("Couldn't load your history")).toBeTruthy()
      expect(screen.queryByText('Personal Best')).toBeNull()
    })

    it('with unknown server info tries the new endpoints and uses them when they answer', async () => {
      mockInfo = null
      const getSummary = jest.spyOn(client.exerciseAPI, 'getSummary').mockResolvedValue(full())
      jest.spyOn(client.exerciseAPI, 'getProgress').mockResolvedValue(progress())
      await render(<HistorySection exercise={exercise} unit="lbs" listHref={LIST} />)
      expect(await screen.findByText('Last time · 7 days ago')).toBeTruthy()
      expect(getSummary).toHaveBeenCalledTimes(1)
    })

    it('with unknown server info falls back to the old cards on a bare 404 (an older server)', async () => {
      mockInfo = null
      jest.spyOn(client.exerciseAPI, 'getSummary').mockRejectedValue({ response: { status: 404, data: '404 page not found' } })
      jest.spyOn(client.exerciseAPI, 'getPRs').mockResolvedValue({ weight: 135, reps: 5, estimated_1rm: 158, date: '2026-10-01T10:00:00Z' } as never)
      jest.spyOn(client.exerciseAPI, 'getHistory').mockResolvedValue([])
      await render(<HistorySection exercise={exercise} unit="lbs" listHref={LIST} />)
      expect(await screen.findByText('Personal Best')).toBeTruthy()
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
      expect(await screen.findByText('Personal Best')).toBeTruthy()
      expect(getSummary).not.toHaveBeenCalled()
      expect(screen.queryByText('Your progress')).toBeNull()
    })
  })
})
