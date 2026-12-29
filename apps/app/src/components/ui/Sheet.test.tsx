import { Animated, Platform, Text } from 'react-native'
import * as Haptics from 'expo-haptics'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { Sheet, SHEET_ANIM_MS, SHEET_CLOSE_MAX_MS } from './Sheet'
import { SHEET } from '../../theme/motion'

// The Modal's props, so a test can play the native side (iOS reporting a finished dismissal).
let mockModalProps: { onDismiss?: () => void } = {}
jest.mock('react-native/Libraries/Modal/Modal', () => ({
  __esModule: true,
  default: (p: { visible?: boolean; children?: unknown; onDismiss?: () => void }) => {
    mockModalProps = p
    return p.visible ? p.children : null
  },
}))

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))

// Terminating a drag springs the sheet back, which is the shortest path to an Animated call.
describe('Sheet native driver', () => {
  const os = Platform.OS
  afterEach(() => {
    Platform.OS = os
    jest.restoreAllMocks()
  })

  it.each([
    ['ios', true],
    ['android', true],
    ['web', false],
  ] as const)('on %s asks for the native driver: %s', async (platform, expected) => {
    Platform.OS = platform
    const spring = jest.spyOn(Animated, 'spring')
    await render(<Sheet open onClose={() => {}}>{null}</Sheet>)
    spring.mockClear()
    await fireEvent(screen.getByTestId('sheet-grabber'), 'responderTerminate', {
      nativeEvent: { touches: [] },
      touchHistory: { touchBank: [], numberActiveTouches: 0, indexOfSingleActiveTouch: -1, mostRecentTimeStamp: 0 },
    })
    expect(spring).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ useNativeDriver: expected }))
  })
})

// Whatever a sheet's action opens next (the photo picker, the camera, another sheet) must wait
// until the sheet has gone: on iOS one presented over a modal that is still dismissing is lost,
// or takes the app down with it.
describe('Sheet and a screen reader', () => {
  it('no parent of its content is an accessibility element, so the buttons inside can be reached', async () => {
    await render(
      <Sheet open onClose={() => {}}>
        <Text accessibilityRole="button">Inside</Text>
      </Sheet>,
    )
    for (let node = screen.getByText('Inside').parent; node; node = node.parent) {
      expect(node.props.accessible).not.toBe(true)
      if (typeof node.type === 'string' && node.props.onClick) expect(node.props.accessible).toBe(false)
    }
  })
})

// A browser refuses to vibrate before anything was pressed, and logs that as an error: a link can open a sheet.
it.each([['ios', 1], ['android', 1], ['web', 0]] as const)('on %s an opening sheet is felt %s times', async (platform, times) => {
  const os = Platform.OS
  Platform.OS = platform
  const felt = jest.spyOn(Haptics, 'selectionAsync').mockResolvedValue(undefined)
  try {
    await render(<Sheet open haptic="selection" onClose={() => {}}>{null}</Sheet>)
    expect(felt).toHaveBeenCalledTimes(times)
  } finally {
    Platform.OS = os
    felt.mockRestore()
  }
})

describe('Sheet onClosed', () => {
  const os = Platform.OS
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => {
    Platform.OS = os
    jest.useRealTimers()
  })

  it('on iOS waits for the native dismissal, not the animation', async () => {
    Platform.OS = 'ios'
    const closed = jest.fn()
    const { rerender } = await render(<Sheet open onClose={() => {}} onClosed={closed}>{null}</Sheet>)
    await rerender(<Sheet open={false} onClose={() => {}} onClosed={closed}>{null}</Sheet>)
    await act(() => { jest.advanceTimersByTime(SHEET_ANIM_MS) })
    expect(closed).not.toHaveBeenCalled()

    await act(() => { mockModalProps.onDismiss?.() })
    expect(closed).toHaveBeenCalledTimes(1)
    await act(() => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    expect(closed).toHaveBeenCalledTimes(1)
  })

  it('on iOS still reports it when the dismissal is never reported', async () => {
    Platform.OS = 'ios'
    const closed = jest.fn()
    const { rerender } = await render(<Sheet open onClose={() => {}} onClosed={closed}>{null}</Sheet>)
    await rerender(<Sheet open={false} onClose={() => {}} onClosed={closed}>{null}</Sheet>)
    await act(() => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    expect(closed).toHaveBeenCalledTimes(1)
  })

  it('on Android reports it after the exit animation', async () => {
    Platform.OS = 'android'
    const closed = jest.fn()
    const { rerender } = await render(<Sheet open onClose={() => {}} onClosed={closed}>{null}</Sheet>)
    await rerender(<Sheet open={false} onClose={() => {}} onClosed={closed}>{null}</Sheet>)
    await act(() => { jest.advanceTimersByTime(SHEET_ANIM_MS) })
    expect(closed).toHaveBeenCalledTimes(1)
  })
})

// The sheet goes out rather than vanishing, still showing what it held: a caller clears its data
// the moment it closes.
describe('Sheet closing', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  it('keeps its content for the exit, then goes', async () => {
    const { rerender } = await render(<Sheet open onClose={() => {}}><Text>Leg day</Text></Sheet>)
    await rerender(<Sheet open={false} onClose={() => {}}>{null}</Sheet>)
    expect(screen.getByText('Leg day')).toBeTruthy()
    await act(() => { jest.advanceTimersByTime(SHEET.close) })
    expect(screen.queryByText('Leg day')).toBeNull()
  })
})

// The keyboard takes its room from KeyboardAvoid; a veil inside it ended where the keyboard began.
it('dims the whole window, not only what is above the keyboard', async () => {
  await render(<Sheet open onClose={() => {}}>{null}</Sheet>)
  const inside = []
  for (let at = screen.getByTestId('sheet-veil', { includeHiddenElements: true }).parent; at; at = at.parent) inside.push(at)
  const grabberUp = []
  for (let at = screen.getByTestId('sheet-grabber', { includeHiddenElements: true }).parent; at; at = at.parent) grabberUp.push(at)
  // What holds the veil holds the sheet's frame too, and is above it.
  expect(inside.length).toBeLessThan(grabberUp.length - 2)
})
