import { ScrollView } from 'react-native'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'

const mockReplace = jest.fn()
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: (...a: unknown[]) => mockReplace(...a), back: jest.fn(), canGoBack: () => false },
  usePreventRemove: () => jest.fn(),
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
const importButton = (n: number) => screen.getByRole('button', { name: n === 0 ? 'Nothing to import' : n === 1 ? 'Import 1 workout' : `Import ${n} workouts` })
const disabled = (el: { props: { accessibilityState?: { disabled?: boolean } } }) => !!el.props.accessibilityState?.disabled

beforeEach(() => { useImportDraft.getState().clear() })
afterEach(() => { run.mockReset(); previewCall.mockReset(); mockReplace.mockClear() })

describe('ImportReview', () => {
  it('returns to Import & export when there is no draft', async () => {
    await render(<ImportReview />)
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/settings/data'))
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
    expect(disabled(importButton(3))).toBe(true)

    await fireEvent.press(screen.getByRole('radio', { name: 'kg' }))
    expect(disabled(importButton(3))).toBe(true)
    await fireEvent.press(screen.getByRole('radio', { name: /Day first/ }))
    await waitFor(() => expect(previewCall).toHaveBeenCalled())
    expect(disabled(importButton(3))).toBe(true)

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

  it('says why nothing can be imported when every workout is already held', async () => {
    draft(makePreview({ workouts: 3, already_imported: 3 }))
    await render(<ImportReview />)
    expect(screen.getByText('Nothing new in this file')).toBeTruthy()
    expect(disabled(importButton(0))).toBe(true)
    expect(screen.queryByText(/Import 0 workouts/)).toBeNull()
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
    await waitFor(() => expect(screen.getByText('Workouts imported')).toBeTruthy())
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('swaps to the result on success and clears the draft', async () => {
    const f = draft()
    run.mockResolvedValue({ imported: 2, skipped_duplicates: 1, created_exercises: 1, warnings: [{ code: 'set_type_flattened', count: 2, detail: 'dropset' }] })
    await render(<ImportReview />)
    await fireEvent.press(importButton(3))
    await waitFor(() => expect(screen.getByText('Workouts imported')).toBeTruthy())
    expect(screen.getByText('Already here, skipped')).toBeTruthy()
    expect(screen.getByText('Exercise created')).toBeTruthy()
    expect(screen.getByText('2 drop sets were imported as normal sets')).toBeTruthy()
    expect(f.dispose).toHaveBeenCalled()
    expect(useImportDraft.getState().file).toBeNull()
    expect(mockReplace).not.toHaveBeenCalledWith('/settings/data')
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
