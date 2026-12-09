import { fireEvent, render, screen } from '@testing-library/react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

import { ImportNewExerciseSheet } from './ImportNewExerciseSheet'
import { exercise } from './importFixtures'

describe('ImportNewExerciseSheet', () => {
  it('requires a muscle and prefills equipment and category from the guess', async () => {
    const onSave = jest.fn()
    const e = exercise({ source_name: 'Zz Lift', new_guess: { muscle_group: '', category: 'cardio', equipment: 'cable' } })
    await render(<ImportNewExerciseSheet exercise={e} onSave={onSave} onClose={jest.fn()} />)
    expect(screen.getByText('Zz Lift')).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Cable' }).props.accessibilityState).toMatchObject({ checked: true })
    expect(screen.getByRole('radio', { name: /Cardio/i }).props.accessibilityState).toMatchObject({ checked: true })

    await fireEvent.press(screen.getByRole('button', { name: 'Use this' }))
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getAllByText('Choose a muscle group.').length).toBeGreaterThan(0)

    await fireEvent.press(screen.getByRole('button', { name: 'List' }))
    await fireEvent.press(screen.getByRole('radio', { name: 'Chest' }))
    await fireEvent.press(screen.getByRole('button', { name: 'Use this' }))
    expect(onSave).toHaveBeenCalledWith({ muscle_group: 'chest', category: 'cardio', equipment: 'cable' })
  })

  it('starts from the guess muscle and falls back to the defaults without a guess', async () => {
    const onSave = jest.fn()
    const e = exercise({ source_name: 'Zz Lift', new_guess: { muscle_group: 'lats', category: 'strength', equipment: 'machine' } })
    const { rerender } = await render(<ImportNewExerciseSheet exercise={e} onSave={onSave} onClose={jest.fn()} />)
    await fireEvent.press(screen.getByRole('button', { name: 'Use this' }))
    expect(onSave).toHaveBeenCalledWith({ muscle_group: 'lats', category: 'strength', equipment: 'machine' })

    onSave.mockClear()
    await rerender(<ImportNewExerciseSheet exercise={exercise({ source_name: 'Other' })} onSave={onSave} onClose={jest.fn()} />)
    expect(screen.getByRole('radio', { name: /body/i }).props.accessibilityState).toMatchObject({ checked: true })
  })
})
