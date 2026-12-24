import { render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { RestChips } from './SettingsParts'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useIsFocused: () => true }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))

it('makes every rest chip 44 points tall, not 44 of the smaller phone rem', async () => {
  await render(<RestChips value={90} onChange={() => {}} />)
  const chips = screen.getAllByRole('button')
  expect(chips.length).toBeGreaterThan(3)
  for (const chip of chips) expect(chip.props.className).toContain('min-h-[44px]')
})
