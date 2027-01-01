import { render, screen } from '@testing-library/react-native'
import { ThingsScreen } from './ThingsScreen'
import { useGoalStore } from './store'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('expo-router', () => ({ router: { canGoBack: () => false, replace: () => {} }, useFocusEffect: () => {} }))
jest.mock('./data', () => ({
  useGoalData: () => ({ ...require('./store').useGoalStore.getState(), ready: true, earned: { plates: [], gear: [] } }),
}))

const SAYS = /could not be saved to your account/

it('says when the account refused some of the goal, and only then', async () => {
  await render(<ThingsScreen />)
  expect(screen.queryByText(SAYS)).toBeNull()
  useGoalStore.setState({ unsaved: true })
  await screen.rerender(<ThingsScreen />)
  expect(screen.getByText(SAYS)).toBeTruthy()
})
