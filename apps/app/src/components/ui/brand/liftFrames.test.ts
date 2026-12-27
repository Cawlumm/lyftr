import { HOLD, LIFT, LIFT_FRAMES, PUMP } from './liftFrames'

// MascotLift picks a picture from these by time: the lift is frames 0 to HOLD, the pump the rest.
test('every frame has its time, in order, and both moves end on the hold', () => {
  expect(LIFT).toHaveLength(HOLD + 1)
  expect(PUMP).toHaveLength(LIFT_FRAMES.length - HOLD)
  for (const times of [LIFT, PUMP]) expect([...times].sort((a, b) => a - b)).toEqual([...times])
})
