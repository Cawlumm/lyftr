import { foodContainer } from './foodContainer'

describe('foodContainer', () => {
  it.each([
    [{ barcode: '5901234123457', serving: '1 cup', unit: 'ml' }, 'packet'],
    [{ serving: '1 bowl', unit: 'g' }, 'bowl'],
    [{ serving: '1/2 Taza (120 ml)', unit: 'ml' }, 'cup'],
    [{ serving: '1 plato', unit: 'g' }, 'plate'],
    [{ serving: '250', unit: 'ml' }, 'cup'],
    [{ serving: '2 slices', unit: 'g' }, null],
    [{ serving: '100 g', unit: 'g' }, null],
    [{}, null],
  ])('%j is served in %s', (food, expected) => {
    expect(foodContainer(food)).toBe(expected)
  })
})
