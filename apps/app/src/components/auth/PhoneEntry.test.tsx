import '../../testing/phoneSwitchOn'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { backupFiles } from '../../lib/backupFiles'
import { takeConnectWish, wishToConnect } from '../../lib/connectWish'
import { useAuthStore } from '../../lib/lyftr'
import { WelcomeScreen } from './WelcomeScreen'

const mockNavigate = jest.fn()
jest.mock('expo-router', () => ({ useRouter: () => ({ navigate: mockNavigate }) }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: require('react-native').View }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => true }))
jest.mock('../../lib/backupFiles', () => ({ backupFiles: null }))
jest.mock('../../phone', () => ({ phone: { find: jest.fn(async () => null), start: jest.fn(), rest: jest.fn(async () => {}), erase: jest.fn(), backend: jest.fn(), info: {} } }))
const mockDemoPress = jest.fn()
jest.mock('./DemoButton', () => ({ DemoButton: () => null, useDemoSignIn: () => ({ busy: false, press: mockDemoPress }) }))

const enterPhone = jest.fn()
const hydrate = jest.fn()
const press = (name: string) => act(async () => { await fireEvent.press(screen.getByRole('button', { name })) })

beforeAll(async () => { await i18n.changeLanguage('en') })
beforeEach(() => {
  mockNavigate.mockReset()
  mockDemoPress.mockReset()
  enterPhone.mockReset().mockResolvedValue(undefined)
  hydrate.mockReset().mockResolvedValue(undefined)
  takeConnectWish()
  useAuthStore.setState({ phoneData: false, phoneFailed: false, enterPhone, hydrate })
})

it('says the new words, and Get started begins on the phone with no page in between', async () => {
  await render(<WelcomeScreen />)
  expect(screen.getByRole('heading', { name: 'Your workout is waiting.' })).toBeTruthy()
  expect(screen.getByText('Three questions, then you lift. Free, no account. What you log is kept on this phone.')).toBeTruthy()
  expect(screen.queryByText('Try demo account')).toBeNull()
  expect(screen.queryByRole('button', { name: 'I already have an account' })).toBeNull()
  await press('Get started')
  expect(enterPhone).toHaveBeenCalledTimes(1)
  expect(mockNavigate).not.toHaveBeenCalled()
})

it('offers to go on with data that is on the phone and not in use', async () => {
  useAuthStore.setState({ phoneData: true })
  await render(<WelcomeScreen />)
  expect(screen.getByText('What you logged is still on this phone.')).toBeTruthy()
  expect(screen.queryByText(/Three questions/)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Get started' })).toBeNull()
  await press('Go on with the data on this phone')
  expect(enterPhone).toHaveBeenCalledTimes(1)
})

it.each([
  ['a full disk', Object.assign(new Error('x'), { name: 'PhoneDataError', cause: new Error('database or disk is full') }), 'There is no room left on this phone. Free some space and try again.'],
  ['data that cannot be read', Object.assign(new Error('x'), { name: 'PhoneDataError' }), 'The data on this phone could not be opened.'],
  ['anything else', new Error('the phone did not answer'), 'That did not work. Try again.'],
])('says what happened on %s, and the button stays', async (_what, error, words) => {
  enterPhone.mockRejectedValueOnce(error)
  await render(<WelcomeScreen />)
  await press('Get started')
  expect(screen.getByText(words)).toBeTruthy()
  await press('Get started')
  expect(screen.queryByText(words)).toBeNull()
})

it('data that could not be opened at the start gets Try again, which looks once more', async () => {
  useAuthStore.setState({ phoneFailed: true })
  await render(<WelcomeScreen />)
  expect(screen.getByText('The data on this phone could not be opened.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Get started' })).toBeNull()
  await press('Try again')
  expect(hydrate).toHaveBeenCalledTimes(1)
  expect(enterPhone).not.toHaveBeenCalled()
})

it('opens Welcome back, with no backup row while there is none', async () => {
  expect(backupFiles).toBeNull()
  await render(<WelcomeScreen />)
  await press("I've used Lyftr before")
  expect(screen.getByText('Welcome back')).toBeTruthy()
  expect(screen.queryByText('Load a backup file')).toBeNull()
  await act(async () => { await fireEvent.press(screen.getByText('Connect to my own server')) })
  expect(mockNavigate).toHaveBeenCalledWith('/login')
})

it('looks around with sample data through the demo sign-in', async () => {
  await render(<WelcomeScreen />)
  await press("I've used Lyftr before")
  await act(async () => { await fireEvent.press(screen.getByText('Look around with sample data')) })
  expect(mockDemoPress).toHaveBeenCalledTimes(1)
})

it('opens the ways back once for someone who asked for their server in Settings', async () => {
  wishToConnect()
  await render(<WelcomeScreen />)
  expect(screen.getByText('Connect to my own server')).toBeTruthy()
  expect(mockNavigate).not.toHaveBeenCalled()
  expect(takeConnectWish()).toBe(false)
})
