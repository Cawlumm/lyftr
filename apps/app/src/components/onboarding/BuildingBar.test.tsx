import { StyleSheet } from 'react-native'
import { act, render, screen } from '@testing-library/react-native'
import * as Haptics from 'expo-haptics'

let mockReduced = false
jest.mock('../../lib/useMotion', () => ({ useMotion: () => require('../../theme/motion').motionFor(mockReduced) }))
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn().mockResolvedValue(undefined),
  impactAsync: jest.fn().mockResolvedValue(undefined),
  NotificationFeedbackType: { Success: 'success' },
  ImpactFeedbackStyle: { Light: 'light' },
}))

import { BuildingBar } from './BuildingBar'
import { BEAT } from './buildingStage'
import { BAR_MOTION, FINISH_BEAT_MS, finishPlan } from './barMotion'

const has = (id: string) => screen.queryByTestId(id, { includeHiddenElements: true }) !== null
const ALL = ['largeLeft', 'largeRight', 'smallLeft', 'smallRight']

beforeEach(() => {
  mockReduced = false
  jest.useFakeTimers()
  jest.clearAllMocks()
})
afterEach(() => jest.useRealTimers())

describe('BuildingBar', () => {
  it('shows the bare bar on the first beat', async () => {
    await render(<BuildingBar beat={BEAT.bare} />)
    expect(has('building-bar')).toBe(true)
    expect(ALL.some((n) => has(`building-${n}`))).toBe(false)
  })

  it('adds one plate per beat, in order, and keeps them', async () => {
    const view = await render(<BuildingBar beat={BEAT.bare} />)
    const on = () => ALL.filter((n) => has(`building-${n}`))
    await view.rerender(<BuildingBar beat={BEAT.largeLeft} />)
    expect(on()).toEqual(['largeLeft'])
    await view.rerender(<BuildingBar beat={BEAT.largeRight} />)
    expect(on()).toEqual(['largeLeft', 'largeRight'])
    await view.rerender(<BuildingBar beat={BEAT.smallLeft} />)
    expect(on()).toEqual(['largeLeft', 'largeRight', 'smallLeft'])
    await view.rerender(<BuildingBar beat={BEAT.smallRight} />)
    await view.rerender(<BuildingBar beat={BEAT.hold} />)
    expect(on()).toEqual(ALL)
  })

  it('is hidden from assistive tech', async () => {
    await render(<BuildingBar beat={BEAT.largeRight} />)
    const box = screen.getByTestId('building-bar-box', { includeHiddenElements: true })
    expect(box.props['aria-hidden'] ?? box.props.accessibilityElementsHidden).toBe(true)
  })

  it('renders the bar that dips and a glint over each plate that goes on', async () => {
    const view = await render(<BuildingBar beat={BEAT.largeLeft} />)
    expect(has('building-bar-body')).toBe(true)
    expect(has('building-glint-largeLeft')).toBe(true)
    expect(has('building-glint-largeRight')).toBe(false)
    await view.rerender(<BuildingBar beat={BEAT.largeRight} />)
    expect(has('building-glint-largeRight')).toBe(true)
  })

  it('taps a light haptic when a plate seats, not when it starts', async () => {
    await render(<BuildingBar beat={BEAT.largeLeft} />)
    expect(Haptics.impactAsync).not.toHaveBeenCalled()
    await act(async () => { await jest.advanceTimersByTimeAsync(170) })
    expect(Haptics.impactAsync).toHaveBeenCalledWith('light')
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1)
  })

  it('hops three times: a light tap on each of the first two landings, the success haptic on the last', async () => {
    await render(<BuildingBar beat={BEAT.lift} />)
    const [first, second, last] = finishPlan().landingsAt
    expect(Haptics.impactAsync).not.toHaveBeenCalled()
    await act(async () => { await jest.advanceTimersByTimeAsync(first) })
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1)
    await act(async () => { await jest.advanceTimersByTimeAsync(second - first) })
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(2)
    expect(Haptics.notificationAsync).not.toHaveBeenCalled()
    await act(async () => { await jest.advanceTimersByTimeAsync(last - second) })
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(2)
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1)
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success')
    await act(async () => { await jest.advanceTimersByTimeAsync(2000) })
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1)
  })

  it('falls back to a light impact when the success haptic is unavailable', async () => {
    ;(Haptics.notificationAsync as jest.Mock).mockRejectedValueOnce(new Error('no'))
    await render(<BuildingBar beat={BEAT.lift} />)
    await act(async () => { await jest.advanceTimersByTimeAsync(FINISH_BEAT_MS) })
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(3)
  })

  it('stops the finish haptics when it unmounts mid-hop', async () => {
    const view = await render(<BuildingBar beat={BEAT.lift} />)
    await act(async () => { await jest.advanceTimersByTimeAsync(100) })
    await view.unmount()
    await act(async () => { await jest.advanceTimersByTimeAsync(2000) })
    expect(Haptics.impactAsync).not.toHaveBeenCalled()
    expect(Haptics.notificationAsync).not.toHaveBeenCalled()
  })

  it('draws the whole bar through one rotating wrapper, so plates tilt with it', async () => {
    await render(<BuildingBar beat={BEAT.largeLeft} />)
    const body = screen.getByTestId('building-bar-body', { includeHiddenElements: true })
    const t = StyleSheet.flatten(body.props.style).transform as Record<string, unknown>[]
    expect(t.map((x) => Object.keys(x)[0])).toEqual(['translateY', 'rotate', 'scaleX', 'scaleY'])
    expect(body.children.length).toBeGreaterThan(0)
  })

  it('stops its haptic timers on unmount', async () => {
    const view = await render(<BuildingBar beat={BEAT.largeLeft} />)
    await view.unmount()
    await act(async () => { await jest.advanceTimersByTimeAsync(500) })
    expect(Haptics.impactAsync).not.toHaveBeenCalled()
  })

  describe('reduced motion', () => {
    beforeEach(() => {
      mockReduced = true
    })

    it('puts plates on in place with no glint, dip or plate haptic', async () => {
      const view = await render(<BuildingBar beat={BEAT.largeLeft} />)
      await view.rerender(<BuildingBar beat={BEAT.smallRight} />)
      expect(ALL.every((n) => has(`building-${n}`))).toBe(true)
      expect(ALL.some((n) => has(`building-glint-${n}`))).toBe(false)
      await act(async () => { await jest.advanceTimersByTimeAsync(1000) })
      expect(Haptics.impactAsync).not.toHaveBeenCalled()
      expect(Haptics.notificationAsync).not.toHaveBeenCalled()
    })

    it('has no rotate, hop or squash transform at any beat', async () => {
      const view = await render(<BuildingBar beat={BEAT.largeLeft} />)
      for (const beat of [BEAT.largeLeft, BEAT.smallRight, BEAT.hold, BEAT.lift]) {
        await view.rerender(<BuildingBar beat={beat} />)
        await act(async () => { await jest.advanceTimersByTimeAsync(300) })
        const body = screen.getByTestId('building-bar-body', { includeHiddenElements: true })
        expect(StyleSheet.flatten(body.props.style).transform).toBeUndefined()
      }
    })

    it('still gives the success haptic at the end', async () => {
      await render(<BuildingBar beat={BEAT.lift} />)
      expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1)
    })
  })
})

describe('BAR_MOTION', () => {
  const f = BAR_MOTION.finish
  it('keeps every rotation within the cap, overshoot included', () => {
    const { tilt, caps } = BAR_MOTION
    // A spring from rest to `deg` overshoots by exp(-pi z / sqrt(1 - z^2)), z = damping / (2 sqrt(stiffness)).
    const overshoot = (c: { damping: number; stiffness: number }) => {
      const z = c.damping / (2 * Math.sqrt(c.stiffness))
      return Math.exp((-Math.PI * z) / Math.sqrt(1 - z * z))
    }
    expect(tilt.largeDeg * (1 + overshoot(tilt.into))).toBeLessThanOrEqual(caps.rotationDeg)
    expect(tilt.largeDeg * overshoot(tilt.level)).toBeLessThanOrEqual(1.6)
    expect(tilt.largeDeg * overshoot(tilt.level)).toBeGreaterThanOrEqual(1.2)
    expect(tilt.smallDeg).toBeLessThan(tilt.largeDeg)
    expect(f.wobbleDeg).toBeLessThanOrEqual(caps.rotationDeg)
  })

  it('never scales past the cap (the breath has ended before the hops begin)', () => {
    expect(f.squash.scaleX).toBeLessThanOrEqual(BAR_MOTION.caps.scale)
    expect(f.squash.scaleY).toBeLessThan(1)
    expect(Math.max(...f.squash.strength)).toBeLessThanOrEqual(1)
  })

  it('hops decay, one landing each, and the beat is the motion plus its rest', () => {
    expect([...f.hopsPx]).toEqual([...f.hopsPx].sort((a, b) => b - a))
    const plan = finishPlan()
    expect(plan.landingsAt).toEqual([380, 700, 960])
    expect(plan.motionMs).toBe(1050)
    expect(plan.beatMs).toBe(1270)
    expect(FINISH_BEAT_MS).toBe(1270)
  })

  it('dips 1.5 times what it did', () => {
    expect(BAR_MOTION.dip.largePx).toBe(5)
    expect(BAR_MOTION.dip.smallPx).toBe(3)
  })
})
