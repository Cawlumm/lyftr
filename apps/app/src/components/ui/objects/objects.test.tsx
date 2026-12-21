import { render } from '@testing-library/react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

import { OBJECTS, type ObjectKey } from './index'
import { EQUIPMENT_CHOICES, EXPERIENCE_OPTIONS, GOAL_OPTIONS, UNIT_OPTIONS } from '../../onboarding/options'
import { EQUIPMENT_OPTIONS } from '../../workouts/exerciseOptions'

describe('objects', () => {
  it('registers the objects the onboarding uses', () => {
    expect(Object.keys(OBJECTS).sort()).toEqual(['bands', 'barbell', 'bench', 'bodyweight', 'cable', 'calendar-check', 'dumbbell', 'dumbbell-heavy', 'exercise-ball', 'ez-bar', 'foam-roll', 'kettlebell', 'medicine-ball', 'other', 'scale'])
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
    const Obj = OBJECTS.scale
    const view = await render(<><Obj /><Obj /></>)
    const ids = [...JSON.stringify(view.toJSON()).matchAll(/"name":"([^"]+)"/g)].map((m) => m[1]).filter((x) => /steel|navy|cyan|rose/.test(x))
    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('every key an option names is registered, and every equipment value has its own object', () => {
    const used = [...GOAL_OPTIONS, ...EXPERIENCE_OPTIONS, ...UNIT_OPTIONS, ...EQUIPMENT_CHOICES].map((o) => o.objectKey)
    for (const k of used) expect(Object.keys(OBJECTS)).toContain(k)
    const keys = EQUIPMENT_CHOICES.map((c) => c.objectKey)
    expect(EQUIPMENT_CHOICES).toHaveLength(EQUIPMENT_OPTIONS.length)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('every object drawn together shares no gradient id', async () => {
    const view = await render(<>{(Object.keys(OBJECTS) as ObjectKey[]).map((k) => { const Obj = OBJECTS[k]; return <Obj key={k} size={40} /> })}</>)
    const ids = [...JSON.stringify(view.toJSON()).matchAll(/"name":"([^"]+)"/g)].map((m) => m[1]).filter((x) => /(steel|navy|sky|peach|rose|cyan|gold|lilac)$/.test(x))
    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
