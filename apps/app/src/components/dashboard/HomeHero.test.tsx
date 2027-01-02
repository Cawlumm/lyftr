import { Dimensions, Text } from 'react-native'
import { act, render, screen } from '@testing-library/react-native'

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('expo-router', () => ({ router: {}, useFocusEffect: () => {} }))

import { HomeHero } from './HomeHero'

const window = Dimensions.get('window')
afterEach(() => act(() => Dimensions.set({ window })))

// What stands beside the stack is drawn up to the screen's side: centred, it ended in the middle of the page.
it.each([[false, 'items-end'], [true, 'items-center']])('with large text the stack (alone: %s) has the class %s', async (alone, side) => {
  Dimensions.set({ window: { ...window, width: 411, height: 914, fontScale: 1.3 } })
  await render(<HomeHero title="Done" rack={null} main={{ title: 'Train', onPress: () => {} }} tower={{ node: <Text>stack</Text>, line: '25 training days', alone, low: false }} />)
  const names = screen.getByTestId('home-tower').props.className as string
  expect(names).toContain(side)
  expect(names).not.toContain('flex-row')
})
