jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

import { OBJECTS, type ObjectKey } from './index'
import { EQUIPMENT_CHOICES, EXPERIENCE_OPTIONS, GOAL_OPTIONS } from '../../onboarding/options'
import { PLACE_OPTIONS } from '../../onboarding/places'
import { EQUIPMENT_OPTIONS } from '../../workouts/exerciseOptions'

describe('objects', () => {
  it('registers the objects the onboarding uses', () => {
    expect(Object.keys(OBJECTS).sort()).toEqual(['bands', 'barbell', 'bench', 'bodyweight', 'cable', 'calendar-check', 'dumbbell', 'dumbbell-heavy', 'exercise-ball', 'ez-bar', 'foam-roll', 'kettlebell', 'medicine-ball', 'other', 'plate-kg', 'plate-lb', 'tape-measure'])
  })

  it('every key has art on disk', () => {
    const { OBJECT_IMAGES } = require('./images')
    for (const k of Object.keys(OBJECTS) as ObjectKey[]) expect(OBJECT_IMAGES[k]).toBeTruthy()
  })

  it('every key an option names is registered, and every equipment value has its own object', () => {
    const used = [...GOAL_OPTIONS, ...EXPERIENCE_OPTIONS, ...PLACE_OPTIONS, ...EQUIPMENT_CHOICES].map((o) => o.objectKey)
    for (const k of used) expect(Object.keys(OBJECTS)).toContain(k)
    const keys = EQUIPMENT_CHOICES.map((c) => c.objectKey)
    // Foam roller and Other never change a plan, so onboarding does not offer them.
    expect(EQUIPMENT_OPTIONS.map((o) => o.value).filter((v) => !EQUIPMENT_CHOICES.some((c) => c.value === v))).toEqual(['foam-roll', 'other'])
    expect(new Set(keys).size).toBe(keys.length)
  })
})
