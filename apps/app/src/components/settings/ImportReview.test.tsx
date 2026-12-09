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
const importButton = (n: number) => screen.getByRole('button', { name: n === 1 ? 'Import 1 workout' : `Import ${n} workouts` })
const disabled = (el: { props: { accessibilityState?: { disabled?: boolean } } }) => !!el.props.accessibilityState?.disabled

beforeEach(() => { useImportDraft.getState().clear() })
afterEach(() => { run.mockReset(); previewCall.mockReset(); mockReplace.mockClear() })

describe('ImportReview', () => {
  it('returns to Import & export when there is no draft', async () => {
    await render(<ImportReview />)
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/settings/data'))
  })

  it('shows the file, counts and range', async () => {
    draft(makePreview({ already_imported: 1 }))
    await render(<ImportReview />)
    expect(screen.getByText('sets.csv')).toBeTruthy()
    expect(screen.getByText('3 workouts, 20 sets')).toBeTruthy()
    expect(screen.getByText('1 is already in Lyftr and will be skipped')).toBeTruthy()
    expect(importButton(2)).toBeTruthy()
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

    await fireEvent.press(screen.getByText('Zz Lift'))
    await fireEvent.press(await screen.findByText('Zottman Curl'))
    await waitFor(() => expect(screen.getByText('→ Zottman Curl')).toBeTruthy())
    expect(disabled(importButton(3))).toBe(false)
  })

  it('choosing a date order re-runs the preview with it and keeps exercise choices', async () => {
    const first = makePreview({ needs_date_order: true, exercises: [exercise({ source_name: 'Zz Lift', suggestions: [{ id: 9, name: 'Zottman Curl' }] })] })
    draft(first)
    previewCall.mockResolvedValue(makePreview({ needs_date_order: true, workouts: 5, exercises: first.exercises }))
    await render(<ImportReview />)
    await fireEvent.press(screen.getByText('Zz Lift'))
    await fireEvent.press(await screen.findByText('Zottman Curl'))
    await waitFor(() => expect(screen.getByText('→ Zottman Curl')).toBeTruthy())

    await fireEvent.press(screen.getByRole('radio', { name: /Month first/ }))
    await waitFor(() => expect(screen.getByText('5 workouts, 20 sets')).toBeTruthy())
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
    await waitFor(() => expect(screen.getByText('4 workouts, 20 sets')).toBeTruthy())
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

  it('tapping the disabled action rings the first unmet field and says why beside it', async () => {
    draft(makePreview({ needs_unit: true }))
    await render(<ImportReview />)
    expect(screen.getByText('Choose the weight unit to continue.')).toBeTruthy()
    await fireEvent.press(importButton(3))
    expect(run).not.toHaveBeenCalled()
  })

  it('says why nothing can be imported when every workout is already held', async () => {
    draft(makePreview({ workouts: 3, already_imported: 3 }))
    await render(<ImportReview />)
    expect(screen.getByText('Nothing new in this file')).toBeTruthy()
    expect(disabled(importButton(0))).toBe(true)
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
    expect(screen.getByText('Skipped, already in Lyftr')).toBeTruthy()
    expect(screen.getByText('New exercises')).toBeTruthy()
    expect(screen.getByText('2 drop sets were imported as normal sets')).toBeTruthy()
    expect(f.dispose).toHaveBeenCalled()
    expect(useImportDraft.getState().file).toBeNull()
    expect(mockReplace).not.toHaveBeenCalledWith('/settings/data')
    await act(async () => { await fireEvent.press(screen.getByRole('button', { name: 'View workouts' })) })
    expect(mockReplace).toHaveBeenCalledWith('/workouts')
  })
})
