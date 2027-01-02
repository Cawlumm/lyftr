import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { getAnimatedStyle } from 'react-native-reanimated'

jest.mock('../../lib/useMotion', () => ({ useMotion: () => ({ reduced: false }) }))
jest.mock('expo-router', () => ({ useIsFocused: () => true }))
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

// Numbers stand for the pictures: the belt is in the hundreds, the headband in the two hundreds.
jest.mock('./gear.generated', () => {
  const art = jest.requireActual('./art.generated').MASCOT_ART
  const all = (name: string) => Array.from({ length: art.frames[name].files.length }, (_, i) => ({ belt: 100 + i, headband: 200 + i }))
  return { MASCOT_GEAR: {
    order: ['belt', 'bag', 'patch', 'medal', 'headband'],
    poses: { lookup: { belt: 1, headband: 2, medal: null } },
    // The wave has one frame with nothing drawn for the headband; the turn and the cheer are whole.
    moves: { turn: all('turn'), cheer: all('cheer'), wave: all('wave').map((s, i) => (i === 3 ? { belt: s.belt } : s)), yawn: all('yawn') },
  } }
})

import { dress } from './gear'
import { MASCOT_GEAR } from './gear.generated'
import { Mascot } from './Mascot'

const hidden = { includeHiddenElements: true }
const over = () => screen.queryAllByTestId(/^mascot-gear-\d+$/, hidden)
const overFrames = () => screen.queryAllByTestId(/^mascot-gear-frame-/, hidden)
const brows = () => screen.queryAllByTestId(/^mascot-face-brow/, hidden)

describe('what he wears', () => {
  const { order, poses } = MASCOT_GEAR

  it('lays the things on from under to over, whatever order they are named in', () => {
    expect(dress(poses.lookup, ['headband', 'belt'], order)).toEqual([1, 2])
  })

  it('leaves a thing out of sight out, and all of them off when one is not drawn', () => {
    expect(dress(poses.lookup, ['medal', 'belt'], order)).toEqual([1])
    expect(dress(poses.lookup, ['belt', 'bag'], order)).toBeNull()
    expect(dress(undefined, ['belt'], order)).toBeNull()
  })

  it('puts them over the pose, and takes the brows as drawn under a headband', async () => {
    const view = await render(<Mascot pose="mascotLookup" size={200} />)
    expect(over()).toHaveLength(0)
    expect(brows().length).toBeGreaterThan(0)
    await view.rerender(<Mascot pose="mascotLookup" size={200} gear={['headband', 'belt']} />)
    expect(over().map((p) => p.props.source)).toEqual([1, 2])
    expect(brows()).toHaveLength(0)
  })

  it('is bare in a pose that has nothing drawn for one of them', async () => {
    await render(<Mascot pose="mascotParty" size={200} gear={['belt']} />)
    expect(over()).toHaveLength(0)
  })

  const play = async (move: 'cheer' | 'tapWave') => {
    await render(<Mascot pose="mascotLookup" size={200} idle="none" gear={['headband', 'belt']} play={{ move, key: 1 }} />)
    await act(async () => {})
    for (const frame of screen.queryAllByTestId(/^mascot-frame-/, hidden)) await fireEvent(frame, 'load')
    for (const piece of overFrames()) await fireEvent(piece, 'load')
  }

  it('wears them on every frame of a drawn movement', async () => {
    jest.useFakeTimers()
    await play('cheer')
    expect(overFrames()).toHaveLength(screen.queryAllByTestId(/^mascot-frame-/, hidden).length * 2)
    jest.useRealTimers()
  })

  // Frames are shown by opacity: how many gear pictures can be seen part way through.
  const styleOf = getAnimatedStyle as unknown as (view: unknown) => { opacity?: number }
  const seen = () => overFrames().filter((p) => styleOf(p).opacity === 1).length

  it.each([['cheer', 2], ['tapWave', 0]] as const)('during %s shows %i of them: a movement with a frame undrawn is bare from end to end', async (move, count) => {
    jest.useFakeTimers()
    await play(move)
    let most = 0
    for (let t = 0; t < 2500; t += 50) {
      await act(async () => { jest.advanceTimersByTime(50) })
      most = Math.max(most, seen())
    }
    expect(most).toBe(count)
    jest.useRealTimers()
  })
})

describe('the gear there is', () => {
  const { MASCOT_GEAR: real } = jest.requireActual('./gear.generated')
  const { MASCOT_ART } = jest.requireActual('./art.generated')

  it('names one entry for every frame of a movement', () => {
    for (const [move, shots] of Object.entries(real.moves as Record<string, unknown[]>)) expect(shots).toHaveLength(MASCOT_ART.frames[move].files.length)
  })

  // One thing not drawn for one picture of a joke takes all of it off him for the whole joke.
  it('keeps everything on through every joke', () => {
    for (const joke of MASCOT_ART.jokes) for (const shot of real.moves[joke]) expect(Object.keys(shot).sort()).toEqual([...real.order].sort())
  })
})
