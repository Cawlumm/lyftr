import { act, renderHook } from '@testing-library/react-native'
import { todayStr } from '@lyftr/shared'

let mockFront: () => void
jest.mock('./newZone', () => ({ lookAtZone: jest.fn(), pageLeft: jest.fn() }))
jest.mock('./outboxTriggers', () => ({ onForeground: (look: () => void) => { mockFront = look; return () => {} } }))

import { startDayWatch, useOnNewDay } from './newDay'

let stop: () => void
beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2026, 11, 30, 23, 0) })
  stop = startDayWatch()
})
afterEach(() => { stop(); jest.useRealTimers() })

it('tells the pages once at midnight, and again at the next', async () => {
  const read = jest.fn()
  await renderHook(() => useOnNewDay(read))
  await act(async () => { jest.advanceTimersByTime(59 * 60_000) })
  expect(read).not.toHaveBeenCalled()
  await act(async () => { jest.advanceTimersByTime(2 * 60_000) })
  expect(todayStr()).toBe('2026-12-31')
  expect(read).toHaveBeenCalledTimes(1)
  await act(async () => { mockFront() })
  expect(read).toHaveBeenCalledTimes(1)
  await act(async () => { jest.advanceTimersByTime(24 * 3600_000) })
  expect(read).toHaveBeenCalledTimes(2)
})
