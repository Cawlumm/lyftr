// The turns the scenes of the Pro page take. On its own: these tests stop the clock and run it on.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native'

let mockReduced = false
let mockFront = true
jest.mock('../../lib/useMotion', () => ({ useMotion: () => ({ reduced: mockReduced, duration: () => 0 }) }))
jest.mock('../../lib/useInFront', () => ({ useInFront: () => mockFront }))
// The stand-in for the phone's motor never ends with the clock stopped.
jest.mock('../../lib/haptics', () => ({ haptic: { select: jest.fn() } }))
jest.mock('../../shop/fit', () => ({ fit: {} }))
jest.mock('../../shop/goals', () => ({ goals: { ClimbPreview: () => null } }))
jest.mock('../../lib/lyftr', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { create } = require('zustand')
  return { useThemeStore: create(() => ({ mode: 'light' })), useSettingsStore: create(() => ({ settings: { weight_unit: 'lbs' } })) }
})

import type { FreeLimits } from '@lyftr/shared'
import { PRO_MOTION } from '../../theme/lyftrMotion'
import { Headline, Preview } from './Preview'
import { useScenes } from './useScenes'

const { sceneMs: TURN, weekMs: WEEK } = PRO_MOTION.preview
const LIMITS: FreeLimits = { programs: 3, scans_a_day: 3, chart_months: 3, suggestions: 3, changed_weeks: 2, muscle_map: 'week' }
const ALL = ['week', 'weights', 'charts', 'muscles', 'goals', 'more']

interface Props { from?: string; paused?: boolean; sent?: FreeLimits }
function Page({ from, paused = false, sent = LIMITS }: Props) {
  const scenes = useScenes({ from, sent, paused })
  return (
    <>
      <Headline scenes={scenes} texts={scenes.list} className="" />
      <Preview scenes={scenes} />
    </>
  )
}

const dot = (scene: string) => screen.queryByTestId(`pro-dot-${scene}`)
const up = () => ALL.filter((s) => dot(s)?.props.accessibilityState.selected).join()
const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms) })
const open = async (props: Props = {}) => { await render(<Page {...props} />); await wait(50) }

beforeEach(() => { mockReduced = false; mockFront = true; jest.useFakeTimers() })
// Off the screen before the clock is given back.
afterEach(async () => { await cleanup(); jest.useRealTimers() })

it('goes from one to the next and round again; the heading a screen reader has stays', async () => {
  await open()
  expect(up()).toBe('week')
  // The week stands longer than the others.
  await wait(TURN)
  expect(up()).toBe('week')
  await wait(WEEK - TURN)
  for (const scene of [...ALL.slice(1), 'week']) {
    expect(up()).toBe(scene)
    await wait(TURN)
  }
  expect(screen.getByRole('header').props.accessibilityLabel).toBe('week')
})

it.each([undefined, 'limit', 'scans', 'chart', 'settings'])('has the same pictures however it was opened: %s', async (from) => {
  await open({ from })
  for (const scene of ALL) expect(dot(scene)).toBeTruthy()
})

it('stays where a tap on a dot puts it', async () => {
  await open()
  await fireEvent.press(dot('muscles')!)
  expect(up()).toBe('muscles')
  await wait(3 * TURN)
  expect(up()).toBe('muscles')
})

// A finger that goes from one place to another and leaves the screen, as the phone reports it.
async function swipe(dx: number, dy = 0) {
  const { props } = screen.getByTestId('pro-swipe')
  const at = (x: number, y: number, time: number) => {
    const touch = { touchActive: true, startPageX: 200, startPageY: 200, startTimeStamp: 1, previousPageX: 200, previousPageY: 200, previousTimeStamp: 1, currentPageX: 200 + x, currentPageY: 200 + y, currentTimeStamp: time }
    return { nativeEvent: { touches: [touch], timestamp: time }, touchHistory: { numberActiveTouches: 1, indexOfSingleActiveTouch: 0, mostRecentTimeStamp: time, touchBank: [touch] }, persist: () => {} }
  }
  await act(async () => {
    props.onStartShouldSetResponderCapture(at(0, 0, 1))
    props.onMoveShouldSetResponderCapture(at(dx, dy, 20))
    if (!props.onMoveShouldSetResponder(at(dx, dy, 20))) return
    props.onResponderGrant(at(0, 0, 20))
    props.onResponderMove(at(dx, dy, 40))
    props.onResponderRelease(at(dx, dy, 40))
  })
}

describe('a swipe', () => {
  it('to the left shows the next, to the right the one before, round the ends too', async () => {
    await open()
    for (const [dx, scene] of [[-80, 'weights'], [-80, 'charts'], [80, 'weights'], [80, 'week'], [80, 'more'], [-80, 'week']] as const) {
      await swipe(dx)
      expect(up()).toBe(scene)
    }
  })

  it.each([-80, 80])('of %d stops the turns', async (dx) => {
    await open()
    await swipe(dx)
    const there = up()
    expect(there).not.toBe('week')
    await wait(3 * WEEK)
    expect(up()).toBe(there)
  })

  it('that goes up or down, or hardly anywhere, is not one', async () => {
    await open()
    await swipe(-40, 120)
    await swipe(-16)
    expect(up()).toBe('week')
    await wait(WEEK)
    expect(up()).toBe('weights')
  })
})

it('does not change by itself with reduced motion; the dots still work', async () => {
  mockReduced = true
  await open()
  await wait(3 * TURN)
  expect(up()).toBe('week')
  await fireEvent.press(dot('goals')!)
  expect(up()).toBe('goals')
})

it.each([['something is over it', true, true], ['the page is not in view', false, false]])('waits while %s', async (_why, paused, front) => {
  mockFront = front
  await open({ paused })
  await wait(3 * TURN)
  expect(up()).toBe('week')
})

it.each([['goal', 'goals', 'week'], ['limit', 'more', 'week'], ['scans', 'more', 'week'], ['chart', 'charts', 'week'], ['weights', 'weights', 'week'], [undefined, 'week', 'weights'], ['settings', 'week', 'weights']])('opened from %s, begins with %s and goes on to %s', async (from, scene, next) => {
  await open({ from })
  expect(up()).toBe(scene)
  await wait(WEEK)
  expect(up()).toBe(next)
})

it('has a picture only for what has a limit, not even when opened for it', async () => {
  await open({ from: 'limit', sent: { suggestions: 3 } })
  expect(['week', 'charts', 'muscles', 'more'].filter((s) => dot(s))).toEqual([])
  expect(up()).toBe('weights')
})
