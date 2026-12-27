import { BackHandler, Text } from 'react-native'
import { render } from '@testing-library/react-native'
import { GymFrame } from './GymFrame'

let mockPath = '/workouts/active'
jest.mock('expo-router', () => ({ usePathname: () => mockPath }))

// With the tab bar away, Android's back is the arrow at the top; a page over the workout keeps its own.
it('leaves the workout on Android back, and only while it is on top', async () => {
  const remove = jest.fn()
  const added = jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove } as never)
  const onClose = jest.fn()
  const view = await render(<GymFrame onClose={onClose}><Text>w</Text></GymFrame>)
  const press = added.mock.calls[0][1] as () => boolean
  expect(press()).toBe(true)
  expect(onClose).toHaveBeenCalledTimes(1)
  mockPath = '/workouts/exercise/3'
  await view.rerender(<GymFrame onClose={onClose}><Text>w</Text></GymFrame>)
  expect(remove).toHaveBeenCalled()
  expect(added).toHaveBeenCalledTimes(1)
})
