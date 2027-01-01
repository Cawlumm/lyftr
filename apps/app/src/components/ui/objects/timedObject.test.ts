import { timedObject } from '.'

jest.mock('./images', () => ({ OBJECT_IMAGES: {} }))

it('draws a shoe for a run on foot only: a bike keeps its machine', () => {
  expect(timedObject('distance_time', true)).toBe('shoe')
  expect(timedObject('distance_time', false)).toBeNull()
  expect(timedObject('time', false)).toBe('bodyweight')
})
