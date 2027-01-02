import { render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { useWorkoutSession } from '../../../lib/lyftr'
import { RestStrip } from './RestStrip'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
let mockScreen = { width: 360, height: 800, scale: 3, fontScale: 1 }
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockScreen }))

const skipSide = async (language: string, fontScale: number) => {
  mockScreen = { ...mockScreen, fontScale }
  await i18n.changeLanguage(language)
  const view = await render(<RestStrip next={90} small={false} overWords="" announce={() => {}} />)
  const side = screen.getByTestId('gym-rest-skip').props.className as string
  await view.unmount()
  return side.includes('flex-1') ? 'centred clock' : 'spread'
}

beforeEach(() => useWorkoutSession.setState({ restEndsAt: Date.now() + 90_000, restDurationSec: 90 }))
afterAll(() => useWorkoutSession.setState({ restEndsAt: null }))

it('keeps the clock centred while Skip has room, and spreads the row before the word would break', async () => {
  expect(await skipSide('en', 1)).toBe('centred clock')
  expect(await skipSide('en', 1.3)).toBe('centred clock')
  expect(await skipSide('es', 1)).toBe('centred clock')
  expect(await skipSide('es', 1.3)).toBe('spread')
})

it('says that the countdown is a rest', async () => {
  await i18n.changeLanguage('en')
  await render(<RestStrip next={90} small={false} overWords="" announce={() => {}} />)
  expect(screen.getByText('Rest')).toBeTruthy()
})
