import { ScrollView } from 'react-native'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'

const mockReplace = jest.fn()
const mockPrevent: { on: boolean; cb?: () => void } = { on: false }
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: (...a: unknown[]) => mockReplace(...a), back: jest.fn(), canGoBack: () => false },
  // The run's own call is the last in a render, after the discard guard's.
  usePreventRemove: (on: boolean, cb: () => void) => { mockPrevent.on = on; mockPrevent.cb = cb; return jest.fn() },
}))
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: jest.fn(() => Promise.resolve()), deactivateKeepAwake: jest.fn(() => Promise.resolve()) }))

import { client } from '../../lib/lyftr'
import { useImportDraft } from '../../stores/importDraft'
import { ImportReview } from './ImportReview'
import { exercise, makePreview, matchedExercise } from './importFixtures'

const run = jest.spyOn(client.importAPI, 'run')
const previewCall = jest.spyOn(client.importAPI, 'preview')
const file = () => ({ part: { uri: 'x' }, name: 'sets.csv', size: 10, dispose: jest.fn() })
const draft = (p = makePreview()) => { const f = file(); useImportDraft.getState().set(f, p); return f }
const importButton = (n: number) => screen.getByRole('button', { name: n === 1 ? 'Import 1 workout' : `Import ${n} workouts` })
const disabled = (el: { props: { accessibilityState?: { disabled?: boolean } } }) => !!el.props.accessibilityState?.disabled

beforeEach(() => { useImportDraft.getState().clear() })
afterEach(() => { run.mockReset(); previewCall.mockReset(); mockReplace.mockClear() })

describe('ImportReview', () => {
  it('returns to Import & export when there is no draft', async () => {
    await render(<ImportReview />)
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/settings/bring'))
  })

  it('shows the file, the three counts, the range and what will be imported', async () => {
    draft(makePreview({ already_imported: 1 }))
    await render(<ImportReview />)
    expect(screen.getByText('sets.csv')).toBeTruthy()
    expect(screen.getByLabelText('3 Workouts')).toBeTruthy()
    expect(screen.getByLabelText('20 Sets')).toBeTruthy()
    expect(screen.getByLabelText('1 Exercises')).toBeTruthy()
    expect(screen.getByText('Mar 1, 2026 to Mar 20, 2026')).toBeTruthy()
    expect(screen.getByText(/1 is already in Lyftr and will be skipped/)).toBeTruthy()
    expect(screen.getByText(/2 will be imported\./)).toBeTruthy()
    expect(importButton(2)).toBeTruthy()
  })

  it('draws the month strip only when the server sent two or more months', async () => {
    draft(makePreview())
    const { unmount } = await render(<ImportReview />)
    expect(screen.queryByRole('image')).toBeNull()
    await unmount()
    useImportDraft.getState().clear()
    draft(makePreview({ workouts: 5, months: [{ month: '2026-03', workouts: 2 }, { month: '2026-04', workouts: 0 }, { month: '2026-05', workouts: 3 }] }))
    await render(<ImportReview />)
    expect(screen.getByRole('image', { name: '5 workouts from March 2026 to May 2026' })).toBeTruthy()
    expect(screen.getByText('Workouts per month')).toBeTruthy()
  })

  it('draws no strip for a single month', async () => {
    draft(makePreview({ months: [{ month: '2026-03', workouts: 3 }] }))
    await render(<ImportReview />)
    expect(screen.queryByRole('image')).toBeNull()
  })

  it('disables the primary until unit, date order and every exercise are settled', async () => {
    const first = makePreview({
      needs_unit: true, needs_date_order: true,
      exercises: [matchedExercise('Bench Press'), exercise({ source_name: 'Zz Lift', suggestions: [{ id: 9, name: 'Zottman Curl' }] })],
    })
    draft(first)
    previewCall.mockResolvedValue(first)
    await render(<ImportReview />)
    expect(screen.getByText('Choose the weight unit to continue.')).toBeTruthy()
    expect(disabled(screen.getByRole('button', { name: 'Import workouts' }))).toBe(true)

    await fireEvent.press(screen.getByRole('radio', { name: 'kg' }))
    expect(disabled(screen.getByRole('button', { name: 'Import workouts' }))).toBe(true)
    await fireEvent.press(screen.getByRole('radio', { name: /Day first/ }))
    await waitFor(() => expect(previewCall).toHaveBeenCalled())
    await waitFor(() => expect(disabled(importButton(3))).toBe(true))

    await fireEvent.press(screen.getByRole('button', { name: /^Zottman Curl/ }))
    await waitFor(() => expect(screen.getByText('→ Zottman Curl')).toBeTruthy())
    expect(disabled(importButton(3))).toBe(false)
  })

  it('choosing a date order re-runs the preview with it and keeps exercise choices', async () => {
    const first = makePreview({ needs_date_order: true, exercises: [exercise({ source_name: 'Zz Lift', suggestions: [{ id: 9, name: 'Zottman Curl' }] })] })
    draft(first)
    previewCall.mockResolvedValue(makePreview({ needs_date_order: true, workouts: 5, exercises: first.exercises }))
    await render(<ImportReview />)
    await fireEvent.press(screen.getByRole('button', { name: /^Zottman Curl/ }))
    await waitFor(() => expect(screen.getByText('→ Zottman Curl')).toBeTruthy())

    await fireEvent.press(screen.getByRole('radio', { name: /Month first/ }))
    await waitFor(() => expect(screen.getByLabelText('5 Workouts')).toBeTruthy())
    expect(previewCall).toHaveBeenCalledWith(expect.anything(), { date_order: 'mdy' })
    expect(screen.getByText('→ Zottman Curl')).toBeTruthy()
  })

  it('keeps the pickers and sends the unit and date order after the re-run preview stops asking', async () => {
    const first = makePreview({ needs_unit: true, needs_date_order: true })
    draft(first)
    previewCall.mockResolvedValue(makePreview({ workouts: 4 }))
    run.mockResolvedValue({ imported: 4, skipped_duplicates: 0, created_exercises: 0, warnings: [] })
    await render(<ImportReview />)
    await fireEvent.press(screen.getByRole('radio', { name: 'lb' }))
    await fireEvent.press(screen.getByRole('radio', { name: /Day first/ }))
    await waitFor(() => expect(screen.getByLabelText('4 Workouts')).toBeTruthy())
    expect(screen.getByRole('radio', { name: 'lb' })).toBeTruthy()
    await fireEvent.press(importButton(4))
    await waitFor(() => expect(run).toHaveBeenCalled())
    expect(run.mock.calls[0][1]).toEqual({ unit: 'lb', date_order: 'dmy' })
  })

  it('a stale date-order answer for a file since left does not land on the draft', async () => {
    const first = makePreview({ needs_date_order: true })
    const f = draft(first)
    let release: (p: typeof first) => void = () => {}
    previewCall.mockReturnValue(new Promise<typeof first>((r) => { release = r }))
    await render(<ImportReview />)
    await fireEvent.press(screen.getByRole('radio', { name: /Day first/ }))
    const other = { part: {}, name: 'other.csv', size: 1, dispose: jest.fn() }
    await act(async () => { useImportDraft.getState().set(other, makePreview({ workouts: 7 })) })
    await act(async () => { release(makePreview({ needs_date_order: true, workouts: 5 })) })
    expect(useImportDraft.getState().preview?.workouts).toBe(7)
    expect(f.dispose).toHaveBeenCalled()
  })

  it('tapping the disabled action scrolls to the first unmet field and says why beside it', async () => {
    draft(makePreview({ needs_unit: true }))
    await render(<ImportReview />)
    expect(screen.getByText('Choose the weight unit to continue.')).toBeTruthy()
    const scrollTo = jest.spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo').mockImplementation(() => {})
    expect(disabled(importButton(3))).toBe(true)
    await fireEvent.press(importButton(3))
    expect(run).not.toHaveBeenCalled()
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ animated: true }))
    scrollTo.mockRestore()
  })

  it('Use suggestions settles only the rows that have one and then enables the action', async () => {
    draft(makePreview({
      exercises: [
        exercise({ source_name: 'A Lift', suggestions: [{ id: 1, name: 'Alpha' }] }),
        exercise({ source_name: 'B Lift', suggestions: [{ id: 2, name: 'Beta' }, { id: 3, name: 'Gamma' }] }),
        exercise({ source_name: 'C Lift' }),
      ],
    }))
    await render(<ImportReview />)
    expect(screen.getByText('Need your choice (3)')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Use suggestions (2)' }))
    await waitFor(() => expect(screen.getByText('Need your choice (1)')).toBeTruthy())
    expect(screen.getByText('→ Alpha')).toBeTruthy()
    expect(screen.getByText('→ Beta')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Use suggestions/ })).toBeNull()
    expect(disabled(importButton(3))).toBe(true)
    await fireEvent.press(screen.getByRole('button', { name: /^Create new/ }))
    expect(screen.getAllByText('C Lift').length).toBeGreaterThan(0)
  })

  it('shows the wait screen instead of the form while the import runs', async () => {
    draft()
    let finish: (r: { imported: number; skipped_duplicates: number; created_exercises: number; warnings: [] }) => void = () => {}
    run.mockReturnValue(new Promise((r) => { finish = r }))
    await render(<ImportReview />)
    await fireEvent.press(importButton(3))
    await waitFor(() => expect(screen.getByText('Importing 3 workouts')).toBeTruthy())
    expect(screen.queryByText('Exercises')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
    await act(async () => { finish({ imported: 3, skipped_duplicates: 0, created_exercises: 0, warnings: [] }) })
    await waitFor(() => expect(screen.getByText('Import finished')).toBeTruthy())
  })

  it('with every workout already held, shows the card and why, and the one action is Done', async () => {
    draft(makePreview({ workouts: 3, already_imported: 3, needs_unit: true, exercises: [exercise({ source_name: 'Zz Lift' })] }))
    await render(<ImportReview />)
    expect(screen.getByText('Nothing new in this file')).toBeTruthy()
    expect(screen.getByText(/All 3 workouts in it are already in Lyftr\./)).toBeTruthy()
    expect(screen.queryByText(/is already in Lyftr and will be skipped|are already in Lyftr and will be skipped/)).toBeNull()
    expect(screen.queryByText('Zz Lift')).toBeNull()
    expect(screen.queryByText('Choose the weight unit to continue.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }))
    expect(mockReplace).toHaveBeenCalledWith('/settings/bring')
    expect(run).not.toHaveBeenCalled()
  })

  it('holds the dates back until the date order is chosen, then shows them', async () => {
    const p = makePreview({ needs_date_order: true, months: [{ month: '2026-03', workouts: 1 }, { month: '2026-04', workouts: 2 }] })
    draft(p)
    previewCall.mockResolvedValue(p)
    await render(<ImportReview />)
    expect(screen.getByText('Choose the date order below to see the dates')).toBeTruthy()
    expect(screen.queryByText('Mar 1, 2026 to Mar 20, 2026')).toBeNull()
    expect(screen.queryByRole('image')).toBeNull()
    expect(screen.getByLabelText('3 Workouts')).toBeTruthy()
    expect(disabled(screen.getByRole('button', { name: 'Import workouts' }))).toBe(true)
    expect(screen.getByText('Choose the date order to continue.')).toBeTruthy()
    await fireEvent.press(screen.getByRole('radio', { name: /Day first/ }))
    await waitFor(() => expect(screen.getByText('Mar 1, 2026 to Mar 20, 2026')).toBeTruthy())
    expect(screen.getByRole('button', { name: 'Import 3 workouts' })).toBeTruthy()
  })

  it('lists the notes from the file under the card, one line each, with where it first happened', async () => {
    draft(makePreview({ warnings: [{ code: 'unreadable_value', count: 2, detail: 'weight: line 4' }, { code: 'brand_new_code', count: 1, detail: 'x' }] }))
    await render(<ImportReview />)
    expect(screen.getByText(/Notes from the file/)).toBeTruthy()
    expect(screen.getByText(/2 values could not be read and were left blank\. First: weight on line 4\./)).toBeTruthy()
    expect(screen.getByText(/1 other note about the file/)).toBeTruthy()
  })

  it('stays put on Back while the import runs, and says why', async () => {
    draft()
    let finish: (r: { imported: number; skipped_duplicates: number; created_exercises: number; warnings: [] }) => void = () => {}
    run.mockReturnValue(new Promise((r) => { finish = r }))
    await render(<ImportReview />)
    expect(mockPrevent.on).toBe(false)
    await fireEvent.press(importButton(3))
    await waitFor(() => expect(screen.getByText('Importing 3 workouts')).toBeTruthy())
    expect(mockPrevent.on).toBe(true)
    expect(screen.queryByText(/still running/)).toBeNull()
    await fireEvent.press(screen.getByRole('button', { name: 'Go back' }))
    expect(screen.getByText('The import is still running. Stay on this page until it finishes.')).toBeTruthy()
    expect(mockReplace).not.toHaveBeenCalledWith('/settings/bring')
    await act(async () => { finish({ imported: 3, skipped_duplicates: 0, created_exercises: 0, warnings: [] }) })
    await waitFor(() => expect(screen.getByText('Import finished')).toBeTruthy())
    expect(screen.queryByText(/still running/)).toBeNull()
  })

  it('does not drop the file while a run that left the page is still reading it', async () => {
    jest.useFakeTimers()
    try {
      const f = draft()
      let finish: (r: { imported: number; skipped_duplicates: number; created_exercises: number; warnings: [] }) => void = () => {}
      run.mockReturnValue(new Promise((r) => { finish = r }))
      const { unmount } = await render(<ImportReview />)
      await fireEvent.press(importButton(3))
      await unmount()
      await act(async () => { jest.runAllTimers() })
      expect(useImportDraft.getState().file).toBe(f)
      await act(async () => { finish({ imported: 3, skipped_duplicates: 0, created_exercises: 0, warnings: [] }) })
      expect(useImportDraft.getState().file).toBeNull()
    } finally {
      jest.useRealTimers()
    }
  })

  it('groups every count the way the stat tiles do', async () => {
    draft(makePreview({ workouts: 1000, sets: 12000, already_imported: 0 }))
    await render(<ImportReview />)
    expect(screen.getByRole('button', { name: 'Import 1,000 workouts' })).toBeTruthy()
    expect(screen.getByText(/1,000 will be imported/)).toBeTruthy()
    expect(screen.getByText('1,000')).toBeTruthy()
  })

  it('shows a failed import beside the action and retries it', async () => {
    draft()
    run.mockRejectedValueOnce({ isAxiosError: true, response: { status: 500, data: {} } }).mockResolvedValueOnce({ imported: 3, skipped_duplicates: 0, created_exercises: 0, warnings: [] })
    await render(<ImportReview />)
    await fireEvent.press(importButton(3))
    await waitFor(() => expect(screen.getByText('Server error. Please try again shortly.')).toBeTruthy())
    await fireEvent.press(importButton(3))
    await waitFor(() => expect(screen.getByText(/workouts? (is|are) in Lyftr/)).toBeTruthy())
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('swaps to the result on success and clears the draft', async () => {
    const f = draft()
    run.mockResolvedValue({ imported: 2, skipped_duplicates: 1, created_exercises: 1, warnings: [{ code: 'set_type_flattened', count: 2, detail: 'dropset' }] })
    await render(<ImportReview />)
    await fireEvent.press(importButton(3))
    await waitFor(() => expect(screen.getByText(/workouts? (is|are) in Lyftr/)).toBeTruthy())
    expect(screen.getByText(/1 was here already\./)).toBeTruthy()
    expect(screen.getByText(/1 exercise is new\./)).toBeTruthy()
    expect(screen.getByText('2 drop sets were imported as normal sets')).toBeTruthy()
    expect(f.dispose).toHaveBeenCalled()
    expect(useImportDraft.getState().file).toBeNull()
    expect(mockReplace).not.toHaveBeenCalledWith('/settings/bring')
    await act(async () => { await fireEvent.press(screen.getByRole('button', { name: 'View workouts' })) })
    expect(mockReplace).toHaveBeenCalledWith('/workouts')
  })

  it('the result shows the range, months and most logged exercises, linking to those with an id', async () => {
    draft(makePreview({
      workouts: 4,
      months: [{ month: '2026-03', workouts: 2 }, { month: '2026-04', workouts: 2 }],
      exercises: [
        matchedExercise('Bench Press', 7),
        exercise({ source_name: 'Zz Lift', count: 30, new_guess: { muscle_group: 'chest', category: 'strength', equipment: 'barbell' } }),
      ],
    }))
    run.mockResolvedValue({ imported: 4, skipped_duplicates: 0, created_exercises: 1, warnings: [] })
    await render(<ImportReview />)
    await fireEvent.press(importButton(4))
    await waitFor(() => expect(screen.getByText('4 workouts are in Lyftr')).toBeTruthy())
    expect(screen.getByText('Mar 1, 2026 to Mar 20, 2026')).toBeTruthy()
    expect(screen.getByRole('image', { name: '4 workouts in this file, from March 2026 to April 2026' })).toBeTruthy()
    expect(screen.getByText('Most logged in this file')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Bench Press/ })).toBeTruthy()
    expect(screen.getByText('Zz Lift')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Zz Lift/ })).toBeNull()
  })
})
