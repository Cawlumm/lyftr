import { fireEvent, render, screen } from '@testing-library/react-native'
import Login from '../../../app/(auth)/login'

// Each thing wrong with a sign-in is said under the field it belongs to, as an alert.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('expo-router', () => ({ router: { canGoBack: () => false, navigate: jest.fn(), back: jest.fn() }, Link: ({ children }: any) => children, useFocusEffect: () => {} }))
jest.mock('../AuthScaffold', () => ({ AuthScaffold: ({ children }: any) => children }))
jest.mock('./ServerDisclosure', () => ({ useServerFirst: () => false, ServerDisclosure: () => null }))
let mockError: unknown = null
jest.mock('../../lib/lyftr', () => ({
  ...jest.requireActual('../../lib/lyftr'),
  useServerInfo: () => null,
  useAuthStore: (sel: (s: unknown) => unknown) =>
    sel({ login: jest.fn(), isLoading: false, error: mockError, clearError: jest.fn(), isAuthenticated: false }),
}))

beforeEach(() => { mockError = null })

const under = (label: string) => {
  // The field's own block: the nearest ancestor that holds both its input and an alert.
  let node = screen.getByLabelText(label).parent
  for (let up = 0; node && up < 6; up++, node = node.parent) {
    const alerts = node.queryAll((n) => n.props.role === 'alert')
    if (alerts.length) return { alerts, holdsOther: node.queryAll((n) => n.props.accessibilityLabel === (label === 'Email' ? 'Password' : 'Email')).length > 0 }
  }
  return { alerts: [], holdsOther: true }
}

it('a wrong password is said under the password', async () => {
  mockError = { key: 'auth.login.failed', cause: { isAxiosError: true, response: { status: 401, data: { code: 'INVALID_CREDENTIALS' } } }, detail: 'full' }
  await render(<Login />)
  expect(screen.getByText('Invalid email or password.')).toBeTruthy()
  expect(under('Password')).toMatchObject({ holdsOther: false })
})

it('an address that is not one is said under the email', async () => {
  await render(<Login />)
  await fireEvent.changeText(screen.getByLabelText('Email'), 'nope')
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }))
  expect(under('Email').alerts).toHaveLength(1)
  expect(under('Email')).toMatchObject({ holdsOther: false })
})
