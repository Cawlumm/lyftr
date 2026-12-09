import { fireEvent, render, screen } from '@testing-library/react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

import { initialChoices, reviewCounts, type ReviewChoices } from '@lyftr/shared'
import { ImportExerciseList } from './ImportExerciseList'
import { exercise, makePreview, matchedExercise } from './importFixtures'

const handlers = () => ({ onOpen: jest.fn(), onChoose: jest.fn(), onFind: jest.fn(), onCreate: jest.fn(), onAcceptSuggestions: jest.fn() })

describe('ImportExerciseList', () => {
  it('lists rows needing a choice first and never folds them; matched rows fold at 8', async () => {
    const needs = Array.from({ length: 10 }, (_, i) => exercise({ source_name: `Odd Lift ${i}` }))
    const matched = Array.from({ length: 10 }, (_, i) => matchedExercise(`Known Lift ${i}`, i + 1))
    const choices: ReviewChoices = {}
    for (const e of needs) choices[e.source_name] = { kind: 'unset' }
    for (const e of matched) choices[e.source_name] = { kind: 'match' }
    await render(<ImportExerciseList exercises={[...matched, ...needs]} choices={choices} {...handlers()} />)

    expect(screen.getByText('Need your choice (10)')).toBeTruthy()
    for (const e of needs) expect(screen.getByText(e.source_name)).toBeTruthy()
    expect(screen.getByText('Matched (10)')).toBeTruthy()
    expect(screen.getByText('Known Lift 5')).toBeTruthy()
    expect(screen.queryByText('Known Lift 6')).toBeNull()
    expect(screen.getAllByRole('button', { name: /^Find in Lyftr:/ })).toHaveLength(10)

    await fireEvent.press(screen.getByRole('button', { name: /more/i }))
    expect(screen.getByText('Known Lift 9')).toBeTruthy()
  })

  it('group headings agree with reviewCounts for the same choices', async () => {
    const p = makePreview({
      exercises: [
        matchedExercise('A', 1),
        exercise({ source_name: 'B', new_guess: { muscle_group: 'chest', category: 'strength', equipment: 'barbell' } }),
        exercise({ source_name: 'C' }),
        exercise({ source_name: 'D', suggestions: [{ id: 4, name: 'Dee' }] }),
      ],
    })
    const choices = initialChoices(p)
    const c = reviewCounts(choices)
    await render(<ImportExerciseList exercises={p.exercises} choices={choices} {...handlers()} />)
    expect(screen.getByText(`Need your choice (${c.needs})`)).toBeTruthy()
    expect(screen.getByText(`Will be created (${c.created})`)).toBeTruthy()
    expect(screen.getByText(`Matched (${c.matched})`)).toBeTruthy()
  })

  it('a row with a suggestion offers it and Other…; one without offers Find in Lyftr and Create new', async () => {
    const h = handlers()
    const withSuggestion = exercise({ source_name: 'Zz Lift', suggestions: [{ id: 9, name: 'Zottman Curl' }] })
    const without = exercise({ source_name: 'Odd Machine' })
    const choices: ReviewChoices = { 'Zz Lift': { kind: 'unset' }, 'Odd Machine': { kind: 'unset' } }
    await render(<ImportExerciseList exercises={[withSuggestion, without]} choices={choices} {...h} />)

    await fireEvent.press(screen.getByRole('button', { name: 'Zottman Curl: Zz Lift' }))
    expect(h.onChoose).toHaveBeenCalledWith('Zz Lift', { kind: 'existing', id: 9, name: 'Zottman Curl' })
    await fireEvent.press(screen.getByRole('button', { name: 'Other…: Zz Lift' }))
    expect(h.onOpen).toHaveBeenCalledWith('Zz Lift')
    await fireEvent.press(screen.getByRole('button', { name: 'Find in Lyftr: Odd Machine' }))
    expect(h.onFind).toHaveBeenCalledWith('Odd Machine')
    await fireEvent.press(screen.getByRole('button', { name: 'Create new: Odd Machine' }))
    expect(h.onCreate).toHaveBeenCalledWith('Odd Machine')
  })

  it('offers Use suggestions only from two settleable rows', async () => {
    const h = handlers()
    const one = [exercise({ source_name: 'A', suggestions: [{ id: 1, name: 'One' }] }), exercise({ source_name: 'B' })]
    const choices: ReviewChoices = { A: { kind: 'unset' }, B: { kind: 'unset' } }
    const { rerender } = await render(<ImportExerciseList exercises={one} choices={choices} {...h} />)
    expect(screen.queryByRole('button', { name: /Use suggestions/ })).toBeNull()
    const two = [...one, exercise({ source_name: 'C', suggestions: [{ id: 2, name: 'Two' }] })]
    await rerender(<ImportExerciseList exercises={two} choices={{ ...choices, C: { kind: 'unset' } }} {...h} />)
    await fireEvent.press(screen.getByRole('button', { name: 'Use suggestions (2)' }))
    expect(h.onAcceptSuggestions).toHaveBeenCalled()
  })

  it('tags only a similar-name or own-exercise match, and drops the arrow when the names are the same', async () => {
    const rows = [
      exercise({ source_name: 'R1', match: { id: 1, name: 'One', how: 'exact' } }),
      exercise({ source_name: 'R2', match: { id: 2, name: 'Two', how: 'normalised' } }),
      exercise({ source_name: 'R3', match: { id: 3, name: 'Three', how: 'alias' } }),
      exercise({ source_name: 'R4', match: { id: 4, name: 'Four', how: 'custom' } }),
      exercise({ source_name: 'R5', match: { id: 5, name: 'Five', how: 'telepathy' } }),
      exercise({ source_name: 'bench press', match: { id: 6, name: 'Bench Press', how: 'exact' } }),
    ]
    const choices = initialChoices(makePreview({ exercises: rows }))
    await render(<ImportExerciseList exercises={rows} choices={choices} {...handlers()} />)
    expect(screen.queryByText('Exact')).toBeNull()
    expect(screen.queryByText('Also known as')).toBeNull()
    expect(screen.getByText('Similar name')).toBeTruthy()
    expect(screen.getByText('Your exercise')).toBeTruthy()
    expect(screen.getAllByText(/^→ /)).toHaveLength(5)
    expect(screen.queryByText('→ Bench Press')).toBeNull()
    expect(screen.getByText('→ Five')).toBeTruthy()
  })

  it('a row to be created shows its muscle and equipment and opens the new-exercise sheet', async () => {
    const h = handlers()
    const e = exercise({ source_name: 'Zz Lift', count: 1, workouts: 1 })
    const choices: ReviewChoices = { 'Zz Lift': { kind: 'new', muscle_group: 'chest', category: 'strength', equipment: 'barbell' } }
    await render(<ImportExerciseList exercises={[e]} choices={choices} {...h} />)
    expect(screen.getByText('Will be created (1)')).toBeTruthy()
    expect(screen.getByText(/chest/i)).toBeTruthy()
    expect(screen.getByText(/barbell/i)).toBeTruthy()
    expect(screen.getByText('1 set in 1 workout')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /more/i })).toBeNull()
    await fireEvent.press(screen.getByText('Zz Lift'))
    expect(h.onCreate).toHaveBeenCalledWith('Zz Lift')
  })

  describe('layout of the name block', () => {
    // On native a flex-1 view in a column with no fixed height has basis 0 and collapses, taking
    // the name and usage line with it. Walk up from the name to its block and read the class.
    const blockOf = (text: string) => {
      let n: any = screen.getByText(text)
      while (n && !String(n.props.className ?? '').includes('min-w-0')) n = n.parent
      return String(n.props.className)
    }

    it('a needs-choice row keeps its name and usage after the preview is re-run, and its block is not flex-1', async () => {
      const h = handlers()
      const before = [exercise({ source_name: 'Odd Machine', count: 1500, workouts: 2 })]
      const choices: ReviewChoices = { 'Odd Machine': { kind: 'unset' } }
      const { rerender } = await render(<ImportExerciseList exercises={before} choices={choices} {...h} />)
      await rerender(<ImportExerciseList exercises={[exercise({ source_name: 'Odd Machine', count: 1500, workouts: 2 })]} choices={{ ...choices }} {...h} />)
      expect(screen.getByText('Odd Machine')).toBeTruthy()
      expect(screen.getByText('1,500 sets in 2 workouts')).toBeTruthy()
      expect(blockOf('Odd Machine')).not.toMatch(/(^|\s)flex-1(\s|$)/)
    })

    it('rows beside a chevron or tag still take the leftover width', async () => {
      const e = exercise({ source_name: 'Zz Lift' })
      const m = matchedExercise('Known Lift')
      await render(<ImportExerciseList exercises={[e, m]} choices={{ 'Zz Lift': { kind: 'new', muscle_group: 'chest', category: 'strength', equipment: 'barbell' }, 'Known Lift': { kind: 'match' } }} {...handlers()} />)
      expect(blockOf('Zz Lift')).toMatch(/flex-1/)
      expect(blockOf('Known Lift')).toMatch(/flex-1/)
    })
  })
})
