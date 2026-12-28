import '../../testing/phoneSwitchOn'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'

process.env.EXPO_PUBLIC_CLOUD_SERVER_URL = 'https://cloud.lyftr.local'

const mockNavigate = jest.fn()
jest.mock('expo-router', () => ({ router: { navigate: mockNavigate }, useRouter: () => ({ navigate: mockNavigate }) }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: require('react-native').View }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => true }))
jest.mock('../../lib/backupFiles', () => ({ backupFiles: { trouble: async () => null } }))
let mockNoConnection = false
jest.mock('../../lib/hostedAccount', () => ({ useNoConnection: () => ({ none: mockNoConnection, asking: false, again: mockAgain }) }))
const mockAgain = jest.fn()
jest.mock('../../phone', () => ({ phone: { find: jest.fn(async () => null), start: jest.fn(), rest: jest.fn(), erase: jest.fn(), backend: jest.fn(), info: {} } }))
jest.mock('./DemoButton', () => ({ DemoButton: () => null, useDemoSignIn: () => ({ busy: false, press: jest.fn() }) }))

const { useAuthStore, useServerStore } = require('../../lib/lyftr') as typeof import('../../lib/lyftr')
const { useAppleLeft } = require('../../lib/leavePhone') as typeof import('../../lib/leavePhone')
const { WelcomeScreen } = require('./WelcomeScreen') as typeof import('./WelcomeScreen')

const hydrate = jest.fn(async () => {})
const press = (name: string) => act(async () => { await fireEvent.press(screen.getByRole('button', { name })) })

beforeAll(async () => { await i18n.changeLanguage('en') })
beforeEach(() => {
  jest.clearAllMocks()
  mockNoConnection = false
  useAuthStore.setState({ phoneData: false, phoneFailed: false, hydrate })
})

it('leads to an account, new or their own, or to a server of their own, and nowhere else', async () => {
  await render(<WelcomeScreen />)
  expect(screen.getAllByRole('button')).toHaveLength(3)
  await press('Get started')
  await press('I already have an account')
  await press('Connect to my own server')
  expect(mockNavigate.mock.calls).toEqual([['/account/create'], ['/account/sign-in'], ['/login']])
})

it('offers no hosted address for an own server', async () => {
  await useServerStore.getState().hydrate()
  expect(useServerStore.getState().serverUrl).toBe('')
})

it('tells who logged here without an account that it is kept', async () => {
  useAuthStore.setState({ phoneData: true })
  await render(<WelcomeScreen />)
  expect(screen.getByText('What you logged is still on this phone. Make an account to go on.')).toBeTruthy()
  await press('Create account')
  expect(mockNavigate).toHaveBeenCalledWith('/account/create')
})

it('without a connection says so, and the button asks again', async () => {
  mockNoConnection = true
  await render(<WelcomeScreen />)
  expect(screen.getByText(i18n.t('account.offline'))).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Get started' })).toBeNull()
  await press('Try again')
  expect(mockAgain).toHaveBeenCalledTimes(1)
  expect(mockNavigate).not.toHaveBeenCalled()
})

it('makes no account while the data cannot be opened', async () => {
  useAuthStore.setState({ phoneFailed: true })
  await render(<WelcomeScreen />)
  expect(screen.queryByRole('button', { name: 'Get started' })).toBeNull()
  await press('Try again')
  expect(hydrate).toHaveBeenCalledTimes(1)
})

it('says when Apple still lists the app after an account was deleted', async () => {
  useAppleLeft.setState({ left: true })
  await render(<WelcomeScreen />)
  expect(screen.getByText('Your account is deleted')).toBeTruthy()
  await press('Done')
  expect(useAppleLeft.getState().left).toBe(false)
})
