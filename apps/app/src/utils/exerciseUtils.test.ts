import { CUSTOM_EXERCISE_MUSCLES } from '@lyftr/shared'
import { muscleParts } from './exerciseUtils'

// The lookup rule and the labels are covered in packages/shared/src/utils/exerciseUtils.test.ts.
describe('muscleParts', () => {
  it('knows every muscle the form offers as itself', () => {
    for (const m of CUSTOM_EXERCISE_MUSCLES) expect(muscleParts(m)).toEqual([m])
  })
  it('takes the words people use, and a group as every part it covers', () => {
    expect(muscleParts('rear deltoid')).toEqual(['shoulders'])
    expect(muscleParts('Obliques')).toEqual(['abdominals'])
    expect(muscleParts('legs')).toEqual(['quadriceps', 'hamstrings', 'calves', 'glutes'])
    expect(muscleParts('')).toEqual([])
  })
})
