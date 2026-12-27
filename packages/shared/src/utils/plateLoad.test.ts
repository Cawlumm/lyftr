import { lbsToDisplay, displayToLbs } from './weight'
import { plateArt, plateLoad, platesFor } from './plateLoad'

const lb = platesFor('lbs')
const kg = platesFor('kg')

describe('plateLoad', () => {
  it('loads both sides alike, the heaviest plate in the middle', () => {
    expect(plateLoad(315, lb)).toEqual({ bar: 45, side: [45, 45, 45], total: 315, exact: true })
    expect(plateLoad(190, lb).side).toEqual([45, 25, 2.5])
    expect(plateLoad(100, kg).side).toEqual([25, 15])
  })

  it('makes a kilo weight stored as pounds exactly', () => {
    const shown = lbsToDisplay(displayToLbs(62.5, 'kg'), 'kg')
    expect(plateLoad(shown, kg)).toMatchObject({ side: [20, 1.25], exact: true })
  })

  it('finds what greedy would miss with the plates a person has', () => {
    expect(plateLoad(105, { bar: 45, sizes: [20, 15] })).toEqual({ bar: 45, side: [15, 15], total: 105, exact: true })
  })

  it('draws the nearest below a weight the plates cannot make, and says so', () => {
    expect(plateLoad(188, lb)).toEqual({ bar: 45, side: [45, 25], total: 185, exact: false })
    expect(plateLoad(110, { bar: 45, sizes: [45] })).toEqual({ bar: 45, side: [], total: 45, exact: false })
  })

  it('is the bare bar at or under its own weight', () => {
    expect(plateLoad(45, lb)).toEqual({ bar: 45, side: [], total: 45, exact: true })
    expect(plateLoad(30, lb)).toEqual({ bar: 45, side: [], total: 45, exact: false })
  })

  it('takes the plates the person owns, else the usual ones', () => {
    expect(platesFor('kg', { plates_kg: { bar: 15, sizes: [10] } })).toEqual({ bar: 15, sizes: [10] })
    expect(platesFor('lbs', {})).toEqual(lb)
  })

  it('picks a picture for a plate of either unit', () => {
    expect([25, 20, 15, 10, 5, 2.5, 1.25].map((s) => plateArt(s, 'kg'))).toEqual([45, 45, 35, 25, 10, 5, 2.5])
    expect([45, 35, 2.5, 1.25, 55].map((s) => plateArt(s, 'lbs'))).toEqual([45, 35, 2.5, 1.25, 45])
  })
})
