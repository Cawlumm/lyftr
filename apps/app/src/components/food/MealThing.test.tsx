import { render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { StyleSheet } from 'react-native'
import { MealRow } from './MealRow'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

const none = () => {}
const row = (meal: any, small: boolean, calories: number) => (
  <MealRow meal={meal} small={small} kcal={calories} open={false} pending={[]} entries={calories ? [{ id: 1, name: 'Rice', calories, servings: 1 } as any] : []}
    onToggle={none} onAdd={none} onEntry={none} onPending={none} />
)

describe.each(['breakfast', 'lunch', 'dinner', 'snacks'])('the picture of %s', (meal) => {
  it.each([[false, 66, 0], [false, 66, 900], [true, 58, 0], [true, 58, 900]])('fits its column (small: %s, %d wide, %d kcal)', async (small, column, kcal) => {
    await render(row(meal, small, kcal))
    const art = screen.getByTestId('meal-thing', { includeHiddenElements: true })
    expect(StyleSheet.flatten(art.props.style).width).toBeLessThanOrEqual(column)
  })
})
