import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { AppState } from 'react-native'

let mockReduced = false
// How long each thing was asked to run: a movement's clock is a second or more.
const mockTiming = jest.fn()
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  return { ...actual, __esModule: true, default: actual.default, withTiming: (to: number, config?: object) => { if (to > 1000) mockTiming(to); return actual.withTiming(to, config) } }
})
jest.mock('../../lib/useMotion', () => ({ useMotion: () => ({ reduced: mockReduced }) }))
let mockFocused = true
jest.mock('expo-router', () => ({ useIsFocused: () => mockFocused }))
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
const mockAppState = jest.spyOn(AppState, 'addEventListener')

import { MASCOT_ART } from './art.generated'
import { forgetJokes, spendJoke, takeJoke } from './jokes'
import { Mascot } from './Mascot'
import { trackFor } from './track'

const hidden = { includeHiddenElements: true }
const frames = () => screen.queryAllByTestId(/^mascot-frame-/, hidden)
const jokes = MASCOT_ART.jokes

beforeEach(() => { forgetJokes(); mockReduced = false; mockFocused = true })

it('tells one a visit, in turn, and another visit starts when the app has been away', () => {
  expect(jokes.length).toBeGreaterThan(1)
  expect(takeJoke('mascotLookup')).toBe(jokes[0])
  expect(takeJoke('mascotBuddy')).toBeNull()
  const change = mockAppState.mock.calls[0][1]
  change('inactive')
  expect(takeJoke('mascotLookup')).toBeNull()
  change('background')
  expect(takeJoke('mascotBuddy')).toBe(jokes[1])
})

it('tells none where a visit has spent it, and keeps its turn where nothing leads from the pose', () => {
  expect(takeJoke('mascotRest')).toBeNull()
  spendJoke()
  expect(takeJoke('mascotLookup')).toBeNull()
})

it('can be told from every pose Home and the finish screen stand him in while awake, each picture put up once', () => {
  for (const joke of jokes) {
    for (const pose of ['lookup', 'buddy']) {
      const track = trackFor([joke], pose, MASCOT_ART.frames)!
      expect(track.joke).toBe(true)
      expect(track.cuts).toHaveLength(track.files.length)
      expect(new Set(track.same).size).toBeLessThan(track.files.length)
    }
    const move = MASCOT_ART.frames[joke]
    expect([move.ms.length, move.lift!.length, move.cuts!.length]).toEqual([move.files.length, move.files.length, move.files.length])
  }
})

const ask = (key: number) => <Mascot pose="mascotLookup" size={200} idle="none" play={{ move: 'tapHop', joke: jokes[0], key }} />

it('puts no picture up with less movement', async () => {
  mockReduced = true
  await render(ask(1))
  expect(frames()).toHaveLength(0)
})

it('lets a second tap go by, and does not tell it again on coming back to the screen', async () => {
  jest.useFakeTimers()
  const view = await render(ask(1))
  await act(async () => {})
  const up = frames().length
  expect(up).toBeGreaterThan(20)
  for (const frame of frames()) await fireEvent(frame, 'load')
  await view.rerender(<Mascot pose="mascotLookup" size={200} idle="none" play={{ move: 'tapWave', key: 2 }} />)
  expect(frames()).toHaveLength(up)
  mockFocused = false
  await view.rerender(ask(1))
  mockTiming.mockClear()
  mockFocused = true
  await view.rerender(ask(1))
  await act(async () => {})
  // Nothing was run again: the pictures of the movement are the ones already up.
  expect(mockTiming).not.toHaveBeenCalled()
  jest.useRealTimers()
})

// Pictures left in from before would load on the way back with nobody counting, and the movement asked for next would wait for them.
it('plays the movement it played last again after a visit elsewhere', async () => {
  jest.useFakeTimers()
  const view = await render(ask(1))
  await act(async () => {})
  for (const frame of frames()) await fireEvent(frame, 'load')
  await act(async () => { jest.advanceTimersByTime(20_000) })
  mockFocused = false
  await view.rerender(ask(1))
  mockFocused = true
  await view.rerender(ask(1))
  expect(frames()).toHaveLength(0)
  await view.rerender(ask(2))
  await act(async () => {})
  mockTiming.mockClear()
  for (const frame of frames()) await fireEvent(frame, 'load')
  expect(mockTiming).toHaveBeenCalled()
  jest.useRealTimers()
})
