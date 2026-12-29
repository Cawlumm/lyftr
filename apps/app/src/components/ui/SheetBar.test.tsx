import { fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { platesFor } from '@lyftr/shared'
import { SheetBar } from './SheetBar'
import { FoodContainer } from './FoodContainer'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

const hidden = { includeHiddenElements: true }

it('puts the real plates for the weight on both sides', async () => {
  await render(<SheetBar weight={185} unit="lbs" plates={platesFor('lbs')} />)
  await fireEvent(screen.getByTestId('sheet-bar', hidden), 'layout', { nativeEvent: { layout: { width: 350 } } })
  // 45 + 25 a side.
  expect(screen.getAllByTestId('sheet-plate', hidden)).toHaveLength(4)
})

it('shows a container only for a food that has one', async () => {
  const view = await render(<FoodContainer food={{ serving: '1 bowl', unit: 'g' }} />)
  expect(screen.getByTestId('food-bowl', hidden)).toBeTruthy()
  await view.rerender(<FoodContainer food={{ serving: '2 slices', unit: 'g' }} />)
  expect(screen.queryByTestId('food-bowl', hidden)).toBeNull()
})
