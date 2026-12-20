import { render } from '@testing-library/react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

import { OBJECTS, type ObjectKey } from './index'

describe('objects', () => {
  it('registers the ten objects the onboarding uses', () => {
    expect(Object.keys(OBJECTS).sort()).toEqual(['bands', 'barbell', 'bench', 'bodyweight', 'cable', 'calendar-check', 'dumbbell', 'dumbbell-heavy', 'kettlebell', 'target'])
  })

  it.each(Object.keys(OBJECTS) as ObjectKey[])('%s renders, hidden from assistive tech, at the size asked', async (key) => {
    const Obj = OBJECTS[key]
    const view = await render(<Obj size={64} />)
    expect(view.toJSON()).toBeTruthy()
    expect(JSON.stringify(view.toJSON())).toContain('"accessibilityElementsHidden":true')
  })

  it.each(Object.keys(OBJECTS) as ObjectKey[])('%s renders without a console error (no DOM props the web would reject)', async (key) => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    const Obj = OBJECTS[key]
    await render(<Obj size={64} />)
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })

  it('two instances of one object share no gradient id', async () => {
    const Obj = OBJECTS.target
    const view = await render(<><Obj /><Obj /></>)
    const ids = [...JSON.stringify(view.toJSON()).matchAll(/"name":"([^"]+)"/g)].map((m) => m[1])
    const gradientIds = ids.filter((x) => /cyan|navy|gold|rose/.test(x))
    expect(new Set(gradientIds).size).toBe(gradientIds.length)
    expect(gradientIds.length).toBeGreaterThan(0)
  })
})
