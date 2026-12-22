import AsyncStorage from '@react-native-async-storage/async-storage'
import { i18n } from '@lyftr/shared'
import { render, screen, fireEvent, within } from '@testing-library/react-native'
import { WelcomeScreen } from './WelcomeScreen'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

const mockNavigate = jest.fn()
jest.mock('expo-router', () => ({ useRouter: () => ({ navigate: mockNavigate }) }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))

const mockTap = jest.fn()
jest.mock('../../lib/haptics', () => ({ haptic: { tap: () => mockTap() } }))

let mockReduced = false
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => mockReduced }))

let mockDemo = false
const mockLogin = jest.fn()
jest.mock('../../lib/lyftr', () => ({
  ...jest.requireActual('../../lib/lyftr'),
  useServerInfo: () => (mockDemo ? { name: 'lyftr', demo_mode: true } : null),
  useAuthStore: (sel: (s: unknown) => unknown) => sel({ login: mockLogin }),
}))

// Every visit but the first: his entrance has its own test (entrance/Entrance.test.tsx).
beforeEach(async () => { mockNavigate.mockReset(); mockTap.mockReset(); mockReduced = false; mockDemo = false; mockLogin.mockReset(); await AsyncStorage.setItem('entrance_unfinished', '2') })

describe('WelcomeScreen', () => {
  it('has one h1 with the value line', async () => {
    await render(<WelcomeScreen />)
    expect(screen.getAllByRole('heading')).toHaveLength(1)
    expect(screen.getByRole('heading', { name: 'Log every lift. See your progress.' })).toBeTruthy()
  })

  // Large text takes more than the screen: whatever does not fit has to be reachable.
  it('scrolls, and fills the screen while it fits', async () => {
    await render(<WelcomeScreen />)
    const page = screen.getByTestId('welcome-scroll')
    for (const name of ['Get started', 'I already have an account']) expect(within(page).getByRole('button', { name })).toBeTruthy()
    expect(within(page).getByRole('heading', { name: 'Log every lift. See your progress.' })).toBeTruthy()
    expect(page.props.contentContainerStyle).toMatchObject({ flexGrow: 1 })
  })

  it('offers sign-up and sign-in', async () => {
    await render(<WelcomeScreen />)
    await fireEvent.press(screen.getByRole('button', { name: 'Get started' }))
    expect(mockNavigate).toHaveBeenLastCalledWith('/register')
    await fireEvent.press(screen.getByRole('button', { name: 'I already have an account' }))
    expect(mockNavigate).toHaveBeenLastCalledWith('/login')
  })

  // Jest runs as native, where the button opens the hosted demo; signing in is DemoButton's own test.
  it('offers the demo only when the server says it is one', async () => {
    const view = await render(<WelcomeScreen />)
    expect(screen.queryByRole('button', { name: 'Try demo account' })).toBeNull()
    await view.unmount()
    mockDemo = true
    await render(<WelcomeScreen />)
    expect(screen.getByRole('button', { name: 'Try demo account' })).toBeTruthy()
    for (const name of ['Get started', 'I already have an account']) expect(screen.getByRole('button', { name })).toBeTruthy()
  })

  it('has the one-line subline and keeps the mascot out of the accessibility tree', async () => {
    await render(<WelcomeScreen />)
    expect(screen.getByText('Simple, fast workout tracking.')).toBeTruthy()
    expect(screen.queryByRole('image', { name: /mascot|buddy/i })).toBeNull()
    expect(screen.getAllByRole('image')).toHaveLength(1)
  })

  it.each([
    ['en', ['Log every lift.', 'See your progress.']],
    ['es', ['Registra cada levantamiento.', 'Mira tu progreso.']],
  ])('puts each sentence of the headline on its own line (%s)', async (lng, lines) => {
    await i18n.changeLanguage(lng)
    try {
      await render(<WelcomeScreen />)
      expect(screen.getByRole('heading').props.children).toBe(lines.join('\n'))
    } finally {
      await i18n.changeLanguage('en')
    }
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

  const drawBuddy = async () => {
    await render(<WelcomeScreen />)
    const slot = screen.getByTestId('welcome-slot', { includeHiddenElements: true })
    await fireEvent(slot, 'layout', { nativeEvent: { layout: { width: 350, height: 380 } } })
    return screen.getByTestId('welcome-buddy', { includeHiddenElements: true })
  }

  it('hops when tapped, and stays a picture to assistive tech', async () => {
    const buddy = await drawBuddy()
    // Under the ground until his picture is there: nothing to tap yet.
    await fireEvent(buddy, 'responderRelease')
    expect(mockTap).not.toHaveBeenCalled()
    await fireEvent(screen.getByTestId('welcome-buddy-picture', { includeHiddenElements: true }), 'load')
    mockTap.mockClear()
    await fireEvent(buddy, 'responderRelease')
    expect(mockTap).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('welcome-buddy')).toBeNull()
    expect(screen.getAllByRole('button')).toHaveLength(2)
  })

  it('stands still under the tap when motion is reduced', async () => {
    mockReduced = true
    await fireEvent(await drawBuddy(), 'responderRelease')
    expect(mockTap).not.toHaveBeenCalled()
  })
})
