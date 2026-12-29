import { act, renderHook } from '@testing-library/react-native'
import { WEEK_DROP } from '../../theme/lyftrMotion'
import { useArriving } from './useArriving'
import type { RackDay } from './week'

// The page in front, as the test says.
let mockFront = true
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react')
  return { useFocusEffect: (run: () => void) => { const front = mockFront; useEffect(() => (front ? run() : undefined), [front, run]) } }
})

const week = (...done: string[]): RackDay[] => ['2026-12-21', '2026-12-22', '2026-12-23'].map((day) => ({ day, how: done.includes(day) ? 'done' : 'none', groups: [] }))

beforeEach(() => { jest.useFakeTimers(); mockFront = true })
afterEach(() => { jest.useRealTimers() })
const after = (ms: number) => act(async () => { jest.advanceTimersByTime(ms) })

it('tells a day finished while the page was covered at once, lets it fall in front, and only once', async () => {
  const at = await renderHook(({ days }: { days: RackDay[] }) => useArriving(days, true), { initialProps: { days: week('2026-12-21') } })
  expect(at.result.current).toBeUndefined()
  mockFront = false
  await at.rerender({ days: week('2026-12-21', '2026-12-23') })
  await after(3000)
  expect(at.result.current).toEqual({ day: '2026-12-23', falls: false })
  mockFront = true
  await at.rerender({ days: week('2026-12-21', '2026-12-23') })
  await after(WEEK_DROP.waitMs)
  expect(at.result.current).toEqual({ day: '2026-12-23', falls: true })
  await after(WEEK_DROP.doneMs)
  expect(at.result.current).toBeUndefined()
  mockFront = false
  await at.rerender({ days: week('2026-12-21', '2026-12-23') })
  mockFront = true
  await at.rerender({ days: week('2026-12-21', '2026-12-23') })
  expect(at.result.current).toBeUndefined()
})

it('says nothing of what was there when the page first came', async () => {
  const at = await renderHook(({ loaded }: { loaded: boolean }) => useArriving(week(...(loaded ? ['2026-12-21'] : [])), loaded), { initialProps: { loaded: false } })
  await at.rerender({ loaded: true })
  await after(3000)
  expect(at.result.current).toBeUndefined()
})
