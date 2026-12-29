import { fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { SearchField } from './SearchField'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

it('clears from a button whose own box is 44 by 44', async () => {
  const onChangeText = jest.fn()
  await render(<SearchField value="oat" onChangeText={onChangeText} />)
  const clear = screen.getByRole('button', { name: 'Clear search' })
  expect(clear.props.className).toContain('h-[44px] w-[44px]')
  await fireEvent.press(clear)
  expect(onChangeText).toHaveBeenCalledWith('')
})
