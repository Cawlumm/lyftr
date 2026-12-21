import { render, screen, fireEvent } from '@testing-library/react-native'
import { WelcomeScreen } from './WelcomeScreen'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

const mockNavigate = jest.fn()
jest.mock('expo-router', () => ({ useRouter: () => ({ navigate: mockNavigate }) }))

let mockReduced = false
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => mockReduced }))

beforeEach(() => { mockNavigate.mockReset(); mockReduced = false })

describe('WelcomeScreen', () => {
  it('has one h1 with the value line', async () => {
    await render(<WelcomeScreen />)
    expect(screen.getAllByRole('heading')).toHaveLength(1)
    expect(screen.getByRole('heading', { name: 'Log every lift. See your progress.' })).toBeTruthy()
  })

  it('offers sign-up and sign-in', async () => {
    await render(<WelcomeScreen />)
    await fireEvent.press(screen.getByRole('button', { name: 'Get started' }))
    expect(mockNavigate).toHaveBeenLastCalledWith('/register')
    await fireEvent.press(screen.getByRole('button', { name: 'I already have an account' }))
    expect(mockNavigate).toHaveBeenLastCalledWith('/login')
  })

  it('names the brand once, as an image', async () => {
    await render(<WelcomeScreen />)
    expect(screen.getByLabelText('Lyftr')).toBeTruthy()
  })

  it('renders static, with everything in place, when motion is reduced', async () => {
    mockReduced = true
    await render(<WelcomeScreen />)
    expect(screen.getByRole('heading', { name: /Log every lift/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Get started' })).toBeTruthy()
  })
})
