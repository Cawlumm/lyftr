import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { WelcomeScreen } from '../WelcomeScreen'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('expo-router', () => ({ useRouter: () => ({ navigate: jest.fn() }) }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))
const mockTap = jest.fn()
jest.mock('../../../lib/haptics', () => ({ haptic: { tap: () => mockTap() } }))
const mockPreloadSignIn = jest.fn()
jest.mock('../../../lib/preloadRoutes', () => ({ preloadSignIn: () => mockPreloadSignIn() }))

jest.mock('./loadShow', () => ({ loadShow: () => Promise.resolve(require('./EntranceShow')) }))

let mockReduced = false
// The mock ends a move as it starts; the entrance has to be caught in the middle.
let mockEnd: (() => void) | undefined
jest.mock('react-native-reanimated', () => {
  const mock = jest.requireActual('react-native-reanimated/mock')
  return {
    ...mock,
    useReducedMotion: () => mockReduced,
    cancelAnimation: () => {},
    withTiming: (to: number, config?: { duration?: number }, done?: (finished: boolean) => void) => {
      if (config?.duration === 2720) mockEnd = () => done?.(true)
      else done?.(true)
      return to
    },
  }
})

const hidden = { includeHiddenElements: true }
const show = () => screen.queryByTestId('welcome-entrance', hidden)
const unfinished = () => AsyncStorage.getItem('entrance_unfinished')

async function open() {
  const view = await render(<WelcomeScreen />)
  await fireEvent(screen.getByTestId('welcome-slot', hidden), 'layout', { nativeEvent: { layout: { width: 350, height: 380 } } })
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0)
  })
  return view
}
const loadAll = async () => {
  for (const picture of screen.getAllByTestId('entrance-picture', hidden)) await fireEvent(picture, 'load')
}
const after = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms)
  })

beforeEach(async () => {
  jest.useFakeTimers()
  await AsyncStorage.clear()
  mockReduced = false
  mockEnd = undefined
  mockTap.mockClear()
  mockPreloadSignIn.mockClear()
})
afterEach(() => {
  jest.useRealTimers()
})

describe('the entrance', () => {
  it('waits for its pictures, is counted until it is over, and leaves him standing', async () => {
    await open()
    expect(show()).toBeTruthy()
    // Four windows of the run sheet, five of hello, the painted shadow and the still.
    expect(screen.getAllByTestId('entrance-picture', hidden)).toHaveLength(11)
    expect(await unfinished()).toBeNull()
    expect(mockPreloadSignIn).not.toHaveBeenCalled()
    await loadAll()
    await after(0)
    expect(await unfinished()).toBe('1')
    expect(mockPreloadSignIn).toHaveBeenCalled()
    expect(screen.getByTestId('welcome-bloom', hidden)).toBeTruthy()
    await act(async () => mockEnd!())
    await after(0)
    expect(show()).toBeNull()
    expect(await unfinished()).toBeNull()
    expect(screen.getByTestId('welcome-buddy-picture', hidden)).toBeTruthy()
  })

  it('plays again the next time', async () => {
    const first = await open()
    await loadAll()
    await act(async () => mockEnd!())
    await after(0)
    await first.unmount()
    await open()
    expect(show()).toBeTruthy()
  })

  it('is left out where it twice did not come to its end', async () => {
    await AsyncStorage.setItem('entrance_unfinished', '2')
    await open()
    expect(show()).toBeNull()
    expect(screen.queryAllByTestId('entrance-picture', hidden)).toHaveLength(0)
  })

  it('gives way to the quick jump when its pictures are late, to play another time', async () => {
    await open()
    const late = screen.getAllByTestId('entrance-picture', hidden)
    await after(700)
    expect(show()).toBeNull()
    expect(mockPreloadSignIn).toHaveBeenCalled()
    // Nothing that arrives afterwards swaps him.
    for (const picture of late) picture.props.onLoad?.()
    await after(0)
    expect(show()).toBeNull()
    expect(await unfinished()).toBeNull()
  })

  it('is not there with reduced motion, and nothing of it is fetched', async () => {
    mockReduced = true
    await open()
    expect(show()).toBeNull()
    expect(screen.getByTestId('welcome-buddy-picture', hidden)).toBeTruthy()
    expect(await unfinished()).toBeNull()
  })

  it('takes no tap while it plays, and the hop is back afterwards', async () => {
    await open()
    await loadAll()
    const buddy = () => screen.getByTestId('welcome-buddy', hidden)
    await fireEvent(buddy(), 'responderRelease')
    expect(mockTap).not.toHaveBeenCalled()
    await act(async () => mockEnd!())
    await after(0)
    await fireEvent(buddy(), 'responderRelease')
    expect(mockTap).toHaveBeenCalledTimes(1)
  })

  it('moves the words and never the buttons, and is no business of a screen reader', async () => {
    await open()
    await loadAll()
    const transformed = (name: string) => {
      for (let node = screen.getByRole('button', { name }).parent; node; node = node.parent) if (StyleSheet.flatten(node.props.style)?.transform) return true
      return false
    }
    expect(screen.getByTestId('welcome-headline').props.style).toBeTruthy()
    expect(transformed('Get started')).toBe(false)
    expect(transformed('I already have an account')).toBe(false)
    expect(screen.queryByTestId('welcome-entrance')).toBeNull()
    expect(screen.getAllByRole('button')).toHaveLength(2)
    expect(screen.getAllByRole('image')).toHaveLength(1)
  })
})
