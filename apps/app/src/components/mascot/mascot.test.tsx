import { readdirSync, statSync } from 'fs'
import { join } from 'path'
import { act, fireEvent, render, screen } from '@testing-library/react-native'

let mockReduced = false
const mockTiming = jest.fn()
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  return { ...actual, __esModule: true, default: actual.default, withTiming: (to: number, config?: object, done?: (finished?: boolean) => void) => { mockTiming(to, config); return actual.withTiming(to, config, done) } }
})
jest.mock('../../lib/useMotion', () => ({ useMotion: () => ({ reduced: mockReduced }) }))
jest.mock('expo-router', () => ({ useIsFocused: () => true }))
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

import { BRAND_FILES } from '../ui/brand'
import { placeFrames, pupilShift } from './art'
import { MASCOT_ART } from './art.generated'
import { Mascot } from './Mascot'
import { greeting, pickFidget, restMood, tapMove, typingLook, type Idle } from './mood'
import { AIR, frameAt, heightScale, jump, LAND_MS, MOVES, peakOf, sample, type Move, type MoveName } from './moves'
import { peek, peekFood, peekGone, readPeek } from './peek'
import { HURRY, trackFor, way } from './track'
import type { Frames } from './art'

const moves = Object.entries(MOVES) as [MoveName, Move][]

beforeEach(() => { mockReduced = false })

describe('the moves', () => {
  it.each(moves)('%s runs in time order, inside its length, and ends as it began', (_, move) => {
    for (const keys of [move.look, move.brows, move.body]) {
      if (!keys) continue
      const times = keys.map((k) => k[0])
      expect(times).toEqual([...times].sort((a, b) => a - b))
      expect(times[times.length - 1]).toBeLessThanOrEqual(move.ms)
    }
    for (const [from, to] of [...(move.eyes ?? []), ...(move.mouth ?? [])]) {
      expect(from).toBeLessThan(to)
      expect(to).toBeLessThanOrEqual(move.ms)
    }
    // Off the ground or leaning at the end would be a jump back to standing.
    expect(move.body?.[move.body.length - 1].slice(1) ?? [0, 0, 0]).toEqual([0, 0, 0])
    expect(sample(move, move.ms)).toEqual(sample(null, 0))
  })

  it('eases from key to key and holds the eyes for their time', () => {
    const move: Move = { ms: 100, eyes: [[10, 20, 'closed']], look: [[0, 0, 0], [100, 1, 0]] }
    expect(sample(move, 15).eyes).toBe('closed')
    expect(sample(move, 20).eyes).toBe('')
    expect(sample(move, 50).x).toBeCloseTo(0.5)
    expect(sample(move, -1).x).toBe(0)
  })

  it('counts drawn pictures by their own uneven times', () => {
    expect([0, 29, 30, 329, 330].map((t) => frameAt([30, 300], t))).toEqual([0, 0, 1, 1, -1])
  })
})

describe('what he does and why', () => {
  it('greets once a day, with a wave after a long gap', () => {
    expect(greeting('2026-12-29', null, null)).toBe('wake')
    expect(greeting('2026-12-29', '2026-12-28', '2026-12-28')).toBe('wake')
    expect(greeting('2026-12-29', '2026-12-28', '2026-12-15')).toBe('welcomeBack')
    expect(greeting('2026-12-29', '2026-12-29', '2026-11-01')).toBeNull()
  })

  it('answers each tap in a row differently', () => {
    expect([1, 2, 3, 4, 9].map(tapMove)).toEqual(['tapHop', 'tapWave', 'glanceSide', 'tapLaugh', 'tapLaugh'])
  })

  it('never repeats a fidget that is not a blink, and only picks real ones', () => {
    for (const idle of ['home', 'list', 'calm', 'asleep'] as Idle[]) {
      let last: MoveName | null = null
      for (let i = 0; i < 200; i++) {
        const next: MoveName = pickFidget(idle, (i * 0.618) % 1, last)!
        expect(MOVES[next]).toBeDefined()
        if (idle !== 'asleep' && next !== 'blink') expect(next).not.toBe(last)
        last = next
      }
    }
    expect(pickFidget('none', 0.5, null)).toBeNull()
  })

  it('rests with the lifter', () => {
    expect([restMood(60, false), restMood(10, false), restMood(0, true)]).toEqual(['asleep', 'peek', 'up'])
  })

  it('follows the line being typed, within its eyes', () => {
    expect([typingLook(0), typingLook(12), typingLook(99)]).toEqual([-1, 0, 1])
    expect([pupilShift(-1, -2, 12), pupilShift(1, -2, 12), pupilShift(0, -2, 12)]).toEqual([-2, 12, 0])
  })

  it('comes up the same for every weigh-in: it is told no number', () => {
    expect(peek.length).toBe(1)
    peek('weighIn')
    const first = readPeek()!
    peekGone(first.n)
    peek('weighIn')
    expect({ ...readPeek()!, n: 0 }).toEqual({ ...first, n: 0 })
    peekGone(readPeek()!.n)
  })

  it('comes up for the first food of a day only', () => {
    peekFood('2026-12-29')
    peekGone(readPeek()!.n)
    peekFood('2026-12-29')
    expect(readPeek()).toBeNull()
  })
})

describe('the jump', () => {
  it('goes up fast, hangs, falls faster and lands in a squash that settles', () => {
    const at = (t: number) => jump(t, 100, 600)
    expect(at(99)).toEqual({ up: 0, squash: 0 })
    expect(at(175).up).toBeGreaterThan(0.8)
    expect([at(300).up, at(470).up]).toEqual([1, 1])
    expect(at(600).up).toBe(0)
    expect(at(670).squash).toBeCloseTo(0.14)
    expect(at(600 + LAND_MS)).toEqual({ up: 0, squash: 0 })
  })

  it('takes its height from the place: the big one all of it, the others no more than that', () => {
    expect(peakOf(MOVES.cheer) * heightScale(MOVES.cheer, AIR.finish)).toBeCloseTo(AIR.finish)
    expect(AIR.finish).toBeGreaterThanOrEqual(0.15)
    // At 320 wide a tap on Home must not carry him into the words above.
    for (const [, move] of moves) if (!move.big) expect(peakOf(move) * heightScale(move, AIR.home)).toBeLessThanOrEqual(AIR.home)
    expect(AIR.home).toBeLessThanOrEqual(0.08)
  })

  it('finds when the drawn pictures are off the ground', () => {
    const cheer: Frames = { ms: [100, 200, 300, 100], cut: [0, 0, 1], files: [1, 2, 3, 4], lift: [0, 0.03, 0.06, 0] }
    expect(trackFor(['cheer'], 'stand', { cheer })!.air).toEqual([100, 600])
  })
})

describe('joining poses', () => {
  const at = (n: number, ms: number[], more: Partial<Frames> = {}): Frames => ({ ms, cut: [0, 0, 1], files: ms.map((_, i) => n + i), ...more })
  const art = {
    turn: at(10, [60, 70], { from: 'lookup', to: 'stand' }),
    'turn-buddy': at(20, [50], { from: 'buddy', to: 'stand' }),
    cheer: at(30, [100, 200], { lift: [0, 0.1] }),
  }

  it('turns to where a movement starts, plays it, and turns back', () => {
    const track = trackFor(['cheer'], 'lookup', art)!
    expect(track.files).toEqual([10, 11, 30, 31, 11, 10])
    expect(track.ms).toEqual([60, 70, 100, 200, 70, 60])
    expect(track.lift).toEqual([0, 0, 0, 0.1, 0, 0])
    expect(track.lead).toBe(130)
  })

  it('needs no turn from the pose the movement starts in', () => {
    expect(trackFor(['cheer'], 'stand', art)!.files).toEqual([30, 31])
  })

  it('goes through a second turn either way round', () => {
    expect(way('lookup', 'buddy', art)).toEqual([{ name: 'turn', back: false }, { name: 'turn-buddy', back: true }])
  })

  it('refuses a movement whose poses cannot be joined, and takes the stand-in that can', () => {
    expect(trackFor(['cheer'], 'party', art)).toBeNull()
    expect(trackFor(['cheer'], 'buddy', { cheer: art.cheer })).toBeNull()
    expect(trackFor(['cheer', 'nod'], 'lookup', { cheer: art.cheer, nod: at(40, [90], { from: 'lookup', to: 'lookup' }) })!.files).toEqual([40])
  })

  it('has every drawn movement a move names, reachable from the poses that play it', () => {
    for (const [, move] of moves) {
      if (!move.frames) continue
      for (const pose of ['lookup', 'buddy', 'stand']) expect(trackFor([move.frames], pose, MASCOT_ART.frames)).not.toBeNull()
    }
  })

  it('has a way between every pose a turn names', () => {
    for (const f of Object.values(MASCOT_ART.frames)) {
      if ((f.from ?? 'stand') !== (f.to ?? 'stand')) expect(way(f.from!, f.to ?? 'stand', MASCOT_ART.frames)).not.toBeNull()
    }
  })
})

describe('the art', () => {
  it('has a picture for every face piece and a time for every drawn picture', () => {
    for (const [pose, face] of Object.entries(MASCOT_ART.faces)) {
      expect(Object.keys(BRAND_FILES).map((k) => k.replace('mascot', '').toLowerCase()).concat('stand')).toContain(pose)
      for (const { box } of Object.values(face.layers)) {
        expect(box[0] + box[2]).toBeLessThanOrEqual(1)
        expect(box[1] + box[3]).toBeLessThanOrEqual(1)
      }
    }
    for (const frames of Object.values(MASCOT_ART.frames)) {
      expect(frames.files).toHaveLength(frames.ms.length)
      if (frames.lift) expect(frames.lift).toHaveLength(frames.ms.length)
    }
    expect(placeFrames([0.2, 0.2, 0.5], [0.2, 0.2, 0.5])).toEqual({ left: 0, top: 0, side: 1 })
  })

  it('weighs under 5.5 MB', () => {
    const size = (dir: string): number => readdirSync(dir).reduce((n, f) => n + (statSync(join(dir, f)).isDirectory() ? size(join(dir, f)) : statSync(join(dir, f)).size), 0)
    expect(size(join(__dirname, '../../../assets/mascot'))).toBeLessThan(5.5 * 1024 * 1024)
  })
})

describe('on the screen', () => {
  const pieces = () => screen.queryAllByTestId(/^mascot-face-/, { includeHiddenElements: true })

  it('wears his face in pieces, and puts no drawn movement in until one is asked for', async () => {
    await render(<Mascot pose="mascotLookup" size={200} />)
    expect(pieces().length).toBeGreaterThan(3)
    expect(screen.queryByTestId('mascot-frame-0', { includeHiddenElements: true })).toBeNull()
  })

  const frames = () => screen.queryAllByTestId(/^mascot-frame-/, { includeHiddenElements: true })

  it('brings the pictures of a movement and the turn to it when it is asked for', async () => {
    jest.useFakeTimers()
    await render(<Mascot pose="mascotLookup" size={200} play={{ move: 'cheer', key: 1 }} />)
    await act(async () => {})
    const { turn, cheer } = MASCOT_ART.frames
    expect(frames()).toHaveLength(turn.files.length * 2 + cheer.files.length)
    jest.useRealTimers()
  })

  it('puts no drawn movement on a pose that nothing leads from', async () => {
    jest.useFakeTimers()
    await render(<Mascot pose="mascotParty" size={200} play={{ move: 'cheer', key: 1 }} />)
    await act(async () => {})
    expect(frames()).toHaveLength(0)
    jest.useRealTimers()
  })

  it('runs a movement out fast before it starts the next one, and does not cut to it', async () => {
    jest.useFakeTimers()
    mockTiming.mockClear()
    const view = await render(<Mascot pose="mascotLookup" size={200} idle="none" play={{ move: 'cheer', key: 1 }} />)
    await act(async () => {})
    for (const [i] of frames().entries()) await fireEvent(screen.getByTestId(`mascot-frame-${i}`, { includeHiddenElements: true }), 'load')
    const whole = Math.max(...mockTiming.mock.calls.map((c) => c[1]?.duration ?? 0))
    expect(whole).toBeGreaterThan(1000)
    await act(async () => { jest.advanceTimersByTime(400) })
    mockTiming.mockClear()
    await view.rerender(<Mascot pose="mascotLookup" size={200} idle="none" play={{ move: 'tapHop', key: 2 }} />)
    expect(mockTiming.mock.calls[0][1]?.duration).toBeLessThanOrEqual(HURRY.mostMs)
    await act(async () => { jest.advanceTimersByTime(HURRY.mostMs) })
    expect(mockTiming.mock.calls.some((c) => c[1]?.duration === MOVES.tapHop.ms)).toBe(true)
    jest.useRealTimers()
  })

  it('is one still picture with reduced motion', async () => {
    mockReduced = true
    await render(<Mascot pose="mascotLookup" size={200} play={{ move: 'cheer', key: 1 }} idle="home" />)
    expect(pieces()).toHaveLength(0)
    expect(screen.queryByTestId('mascot-frame-0', { includeHiddenElements: true })).toBeNull()
  })

  it('has a face on every pose a mascot is drawn in', () => {
    for (const pose of ['lookup', 'buddy', 'stand', 'key', 'plate', 'board', 'plug', 'rest', 'bowl', 'scale']) expect(MASCOT_ART.faces[pose]).toBeDefined()
    expect(MASCOT_ART.faces.rest.layers['eyes-open']).toBeDefined()
  })

  it('keeps his eyes shut where the mood asks for it, motion or none', async () => {
    mockReduced = true
    await render(<Mascot pose="mascotLookup" size={200} mood="asleep" />)
    expect(pieces().map((p) => p.props.testID)).toEqual(['mascot-face-eyes-closed'])
  })
})
