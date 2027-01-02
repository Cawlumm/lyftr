// The walk's clock: said once, a tap at each landing, over on its own or at a touch.
import { AccessibilityInfo } from 'react-native'
import { act, renderHook } from '@testing-library/react-native'

jest.mock('../../lib/haptics', () => ({ haptic: { tap: jest.fn() } }))
jest.mock('../../lib/useMotion', () => ({ useMotion: () => ({ reduced: false }) }))

import { haptic } from '../../lib/haptics'
import type { Played } from './useWalk'
import { useWalkClock } from './walkClock'

const play: Played['play'] = { id: 1, to: 4, walk: { kind: 'walk', from: 2, fill: 0 } }
const clock = () => renderHook(() => useWalkClock(play, 7, 'You are on step 4'))

beforeEach(() => { jest.useFakeTimers(); jest.mocked(haptic.tap).mockClear() })
afterEach(() => { jest.useRealTimers() })

it('starts once the plates can be seen, says where he got to and taps at each landing', async () => {
  const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear()
  const { result } = await clock()
  expect(say).not.toHaveBeenCalled()
  await act(async () => result.current.ready())
  expect(say).toHaveBeenCalledTimes(1)
  expect(result.current.done).toBe(false)
  await act(async () => { jest.advanceTimersByTime(result.current.line!.total) })
  expect(haptic.tap).toHaveBeenCalledTimes(2)
  expect(result.current.done).toBe(true)
})

it('is over at a touch, with no taps after it', async () => {
  const { result } = await clock()
  await act(async () => result.current.ready())
  await act(async () => result.current.finish())
  expect(result.current.done).toBe(true)
  await act(async () => { jest.advanceTimersByTime(5000) })
  expect(haptic.tap).not.toHaveBeenCalled()
})
