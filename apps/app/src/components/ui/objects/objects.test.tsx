jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

import { OBJECTS, type ObjectKey } from './index'
import { EQUIPMENT_CHOICES, EXPERIENCE_OPTIONS, GOAL_OPTIONS } from '../../onboarding/options'
import { PLACE_OPTIONS } from '../../onboarding/places'
import { EQUIPMENT_OPTIONS } from '../../workouts/exerciseOptions'

describe('objects', () => {
  it('every key has art on disk', () => {
    const { OBJECT_IMAGES } = require('./images')
    for (const k of Object.keys(OBJECTS) as ObjectKey[]) expect(OBJECT_IMAGES[k]).toBeTruthy()
  })

  it('the registry is exactly what the options name, and every equipment value has its own object', () => {
    const used = [...GOAL_OPTIONS, ...EXPERIENCE_OPTIONS, ...PLACE_OPTIONS, ...EQUIPMENT_CHOICES].map((o) => o.objectKey)
    // Both ways: a picture nothing names would only make the app bigger.
    expect([...new Set(used)].sort()).toEqual(Object.keys(OBJECTS).sort())
    const keys = EQUIPMENT_CHOICES.map((c) => c.objectKey)
    // Foam roller and Other never change a plan, so onboarding does not offer them.
    expect(EQUIPMENT_OPTIONS.map((o) => o.value).filter((v) => !EQUIPMENT_CHOICES.some((c) => c.value === v))).toEqual(['foam-roll', 'other'])
    expect(new Set(keys).size).toBe(keys.length)
  })
})
