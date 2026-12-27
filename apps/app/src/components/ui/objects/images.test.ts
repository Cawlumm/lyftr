import { OBJECTS } from './index'
import { OBJECT_IMAGES } from './images'

describe('object images', () => {
  it('only names registered objects', () => {
    for (const k of Object.keys(OBJECT_IMAGES)) expect(Object.keys(OBJECTS)).toContain(k)
  })
})
