import { holdsTwoDumbbells } from './catalogLoad'
import { needsWeight } from './trackingType'
import catalog from './catalogLoad.fixtures.json'

// Every "other" and "dumbbell" exercise of the catalogue, by name, in the group it belongs to.
const other = (name: string) => ({ name, equipment: 'other' })
const dumbbell = (name: string) => ({ name, equipment: 'dumbbell' })

it('logs the body-weight ones under "other" without asking for a weight', () => {
  expect(catalog.other.bodyWeight.filter((n) => needsWeight(other(n)))).toEqual([])
})

it('asks for a weight on every loaded one under "other"', () => {
  expect(catalog.other.asked.filter((n) => !needsWeight(other(n)))).toEqual([])
})

it('says per dumbbell where two are held, and nowhere else', () => {
  expect(catalog.dumbbell.two.filter((n) => !holdsTwoDumbbells(dumbbell(n)))).toEqual([])
  expect(catalog.dumbbell.plain.filter((n) => holdsTwoDumbbells(dumbbell(n)))).toEqual([])
})

it('knows a translated exercise by its catalogue name, and takes a person\'s own at its gear', () => {
  expect(needsWeight({ name: 'Fondos en anillas', catalog_name: 'Ring Dips', equipment: 'other' })).toBe(false)
  expect(needsWeight({ name: 'Ring Dips', is_custom: true, equipment: 'other' })).toBe(true)
  expect(holdsTwoDumbbells({ name: 'Hammer Curls', is_custom: true, equipment: 'dumbbell' })).toBe(false)
})
