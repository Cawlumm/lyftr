import { fireEvent, render, screen } from '@testing-library/react-native'
import { Notice } from './Notice'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

const window = (width: number, fontScale = 1) =>
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width, height: 800, scale: 2, fontScale })
const draw = (onPress = jest.fn()) => render(<Notice title="Did not come" text="You can still log." action={{ label: 'Try again', onPress }} />)

afterEach(() => jest.restoreAllMocks())

it.each([
  ['a usual phone', 390, 1, false],
  ['a small phone', 320, 1, true],
  ['large text', 390, 1.5, true],
])('on %s, is the button under the words: %s', async (_name, width, fontScale, under) => {
  window(width as number, fontScale as number)
  await draw()
  expect(/\bflex-row\b/.test(screen.getByTestId('notice').props.className)).toBe(!under)
})

it('asks again on a press', async () => {
  const again = jest.fn()
  await draw(again)
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }))
  expect(again).toHaveBeenCalled()
})
