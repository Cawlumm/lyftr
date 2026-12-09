import { render, screen } from '@testing-library/react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

import type { ImportResult, ResultSummary } from '@lyftr/shared'
import { ImportResultView } from './ImportResultView'

const result: ImportResult = { imported: 2, skipped_duplicates: 0, created_exercises: 0, warnings: [] } as unknown as ImportResult
const summary: ResultSummary = {
  first_date: '2026-01-05',
  last_date: '2026-02-20',
  months: [{ month: '2026-01', workouts: 3 }, { month: '2026-02', workouts: 2 }],
  top: [{ id: 7, name: 'Bench Press', sets: 25 }, { name: 'Row', sets: 12 }],
}

describe('ImportResultView', () => {
  it('labels the months as the file\'s workouts while the heading counts what was imported', async () => {
    await render(<ImportResultView result={result} summary={summary} />)
    expect(screen.getByRole('image', { name: /^5 workouts in this file, from January 2026 to February 2026$/ })).toBeTruthy()
    expect(screen.getByText('2 workouts are in Lyftr')).toBeTruthy()
  })

  it('shows an exercise once', async () => {
    await render(<ImportResultView result={result} summary={summary} />)
    expect(screen.getAllByText('Bench Press')).toHaveLength(1)
  })
})
