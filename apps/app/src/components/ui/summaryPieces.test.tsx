import { fireEvent, render, screen } from '@testing-library/react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

import { ActionChip, IconTile, MonthBars, ProportionBar, StatRow, StatTile, Tag } from '.'
import { Dumbbell, Plus } from './icons'

describe('summary pieces', () => {
  it('StatRow reads each column as one phrase', async () => {
    await render(<StatRow items={[{ value: '214', label: 'Workouts' }, { value: '3,482', label: 'Sets' }, { value: '46', label: 'Exercises' }]} />)
    expect(screen.getByLabelText('214 Workouts')).toBeTruthy()
    expect(screen.getByLabelText('3,482 Sets')).toBeTruthy()
    expect(screen.getByLabelText('46 Exercises')).toBeTruthy()
  })

  it('StatTile shows its value and label as one phrase', async () => {
    await render(<StatTile icon={Dumbbell} value="205" label="Workouts imported" />)
    expect(screen.getByLabelText('205 Workouts imported')).toBeTruthy()
    expect(screen.getByText('205')).toBeTruthy()
  })

  it('IconTile renders its icon without a name of its own', async () => {
    await render(<IconTile icon={Plus} tone="success" />)
    expect(screen.queryByRole('image')).toBeNull()
  })

  it('Tag shows its label', async () => {
    await render(<Tag label="Similar name" />)
    expect(screen.getByText('Similar name')).toBeTruthy()
  })

  it('ActionChip is a named button that presses', async () => {
    const onPress = jest.fn()
    await render(<ActionChip label="Other…" accessibilityLabel="Other…: Cable Row" icon={Plus} onPress={onPress} />)
    await fireEvent.press(screen.getByRole('button', { name: 'Other…: Cable Row' }))
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('MonthBars is one image named by its label, with the years under it', async () => {
    const months = [{ month: '2024-11', amount: 2 }, { month: '2024-12', amount: 0 }, { month: '2025-01', amount: 3 }, { month: '2025-02', amount: 1 }, { month: '2025-03', amount: 4 }, { month: '2025-04', amount: 2 }]
    await render(<MonthBars months={months} label="12 workouts from November 2024 to April 2025" />)
    expect(screen.getByRole('image', { name: '12 workouts from November 2024 to April 2025' })).toBeTruthy()
    expect(screen.getByText('2025', { includeHiddenElements: true })).toBeTruthy()
    // the first run is always named, however short
    expect(screen.getByText('2024', { includeHiddenElements: true })).toBeTruthy()
  })

  it('MonthBars names the first year of a Nov to Feb series even though both runs are short', async () => {
    const months = [{ month: '2025-11', amount: 1 }, { month: '2025-12', amount: 1 }, { month: '2026-01', amount: 1 }, { month: '2026-02', amount: 1 }]
    await render(<MonthBars months={months} label="x" />)
    expect(screen.getByText('2025', { includeHiddenElements: true })).toBeTruthy()
    expect(screen.queryByText('2026', { includeHiddenElements: true })).toBeNull()
  })

  it('ProportionBar draws nothing a screen reader can reach', async () => {
    await render(<ProportionBar segments={[{ tone: 'success', amount: 39 }, { tone: 'info', amount: 4 }, { tone: 'warning', amount: 0 }]} />)
    expect(screen.toJSON()).toBeTruthy()
    expect(screen.queryByRole('image')).toBeNull()
  })
})
