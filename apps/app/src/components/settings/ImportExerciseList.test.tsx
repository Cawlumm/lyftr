import { fireEvent, render, screen } from '@testing-library/react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

import type { ReviewChoices } from '@lyftr/shared'
import { ImportExerciseList } from './ImportExerciseList'
import { exercise, matchedExercise } from './importFixtures'

describe('ImportExerciseList', () => {
  it('lists rows needing a choice first and never folds them; matched rows fold at 8', async () => {
    const needs = Array.from({ length: 10 }, (_, i) => exercise({ source_name: `Odd Lift ${i}` }))
    const matched = Array.from({ length: 10 }, (_, i) => matchedExercise(`Known Lift ${i}`, i + 1))
    const choices: ReviewChoices = {}
    for (const e of needs) choices[e.source_name] = { kind: 'unset' }
    for (const e of matched) choices[e.source_name] = { kind: 'match' }
    await render(<ImportExerciseList exercises={[...matched, ...needs]} choices={choices} onOpen={jest.fn()} />)

    expect(screen.getByText('Needs a choice (10)')).toBeTruthy()
    for (const e of needs) expect(screen.getByText(e.source_name)).toBeTruthy()
    expect(screen.getByText('Matched (10)')).toBeTruthy()
    expect(screen.getByText('Known Lift 5')).toBeTruthy()
    expect(screen.queryByText('Known Lift 6')).toBeNull()
    expect(screen.getAllByText('Choose…')).toHaveLength(10)

    await fireEvent.press(screen.getByRole('button', { name: /more/i }))
    expect(screen.getByText('Known Lift 9')).toBeTruthy()
  })

  it('does not fold a group of eight or fewer, and says what a new exercise will be', async () => {
    const e = exercise({ source_name: 'Zz Lift', count: 1, workouts: 1 })
    const choices: ReviewChoices = { 'Zz Lift': { kind: 'new', muscle_group: 'chest', category: 'strength', equipment: 'barbell' } }
    const onOpen = jest.fn()
    await render(<ImportExerciseList exercises={[e]} choices={choices} onOpen={onOpen} />)
    expect(screen.getByText('Will be created (1)')).toBeTruthy()
    expect(screen.getByText('New exercise · Chest · Barbell')).toBeTruthy()
    expect(screen.getByText('1 set in 1 workout')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /more/i })).toBeNull()
    await fireEvent.press(screen.getByText('Zz Lift'))
    expect(onOpen).toHaveBeenCalledWith('Zz Lift')
  })
})
