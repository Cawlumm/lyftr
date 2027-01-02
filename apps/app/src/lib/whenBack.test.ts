const mockAnswers = jest.fn(async () => false)
let mockFront: () => void
let mockIn = true
jest.mock('./lyftr', () => ({ serverAnswers: () => mockAnswers() }))
jest.mock('./outboxTriggers', () => ({ isForeground: () => mockIn, onForeground: (cb: () => void) => { mockFront = cb; return () => { mockFront = () => {} } } }))

import { whenBack } from './whenBack'

beforeEach(() => { jest.useFakeTimers(); mockAnswers.mockReset().mockResolvedValue(false); mockIn = true })
afterEach(() => jest.useRealTimers())

it('reads once when the server answers, and then asks no more', async () => {
  const read = jest.fn()
  const stop = whenBack(read)
  await jest.advanceTimersByTimeAsync(60_000)
  expect(mockAnswers.mock.calls.length).toBeGreaterThan(1)
  expect(read).not.toHaveBeenCalled()
  mockAnswers.mockResolvedValue(true)
  await jest.advanceTimersByTimeAsync(40_000)
  expect(read).toHaveBeenCalledTimes(1)
  const asked = mockAnswers.mock.calls.length
  await jest.advanceTimersByTimeAsync(3600_000)
  expect(read).toHaveBeenCalledTimes(1)
  expect(mockAnswers).toHaveBeenCalledTimes(asked)
  stop()
})

it('reads once on coming to the front, asks nobody in the background, and stops with the page', async () => {
  const read = jest.fn()
  mockIn = false
  const stop = whenBack(read)
  await jest.advanceTimersByTimeAsync(120_000)
  expect(mockAnswers).not.toHaveBeenCalled()
  mockFront()
  expect(read).toHaveBeenCalledTimes(1)
  stop()
  mockIn = true
  await jest.advanceTimersByTimeAsync(120_000)
  expect(mockAnswers).not.toHaveBeenCalled()
})
