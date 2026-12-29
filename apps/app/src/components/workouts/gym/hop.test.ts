import { GYM_MOMENT } from '../../../theme/lyftrMotion'
import { hopPlace, turnShare } from './hop'

// Both are called while a style is worked out on the UI thread. A browser runs them either way; an
// iPhone closes the app when one of them is an ordinary function.
it.each([hopPlace, turnShare])('%p runs on the UI thread', (fn) => {
  expect((fn as unknown as { __workletHash?: number }).__workletHash).toEqual(expect.any(Number))
})

it('starts at the front, ends at the back, and is clear of the other plate where they change places', () => {
  expect(hopPlace(0, 1, 360)).toEqual({ x: 0, y: -0, scale: 1 })
  const back = hopPlace(1, 1, 360)
  expect(back.x).toBeCloseTo(0)
  expect([back.y, back.scale]).toEqual([-GYM_MOMENT.hop.up, GYM_MOMENT.hop.scale])
  const apart = hopPlace(0.5, 1, 360).x - hopPlace(0.5, -1, 360).x
  expect(apart).toBeGreaterThan(360 * 0.75)
})

it('stands at the start of a turn until the value has moved, and at the end after it', () => {
  expect([turnShare(0, 0), turnShare(0, 1), turnShare(0.25, 1), turnShare(1, 1), turnShare(1, 2)]).toEqual([1, 0, 0.25, 1, 0])
})
