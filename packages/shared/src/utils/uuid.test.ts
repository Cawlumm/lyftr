import { uuidV4 } from './uuid'

describe('uuidV4', () => {
  it('is a lower-case v4 uuid, different each time', () => {
    const a = uuidV4()
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(uuidV4()).not.toBe(a)
  })
})
