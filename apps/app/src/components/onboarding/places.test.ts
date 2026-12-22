import { EQUIPMENT_CHOICES } from './options'
import { PLACE_EQUIPMENT, PLACE_OPTIONS, placeOf, type PresetPlace } from './places'

const presets = Object.entries(PLACE_EQUIPMENT) as [PresetPlace, readonly string[]][]

describe('places', () => {
  it('sends the equipment each preset promises', () => {
    expect(PLACE_EQUIPMENT).toEqual({
      gym: ['body-only', 'barbell', 'dumbbell', 'machine', 'cable'],
      dumbbells: ['body-only', 'dumbbell'],
      none: ['body-only'],
    })
  })

  it.each(presets)('%s uses only equipment the server knows, and reads back as itself in any order', (place, equipment) => {
    const known = EQUIPMENT_CHOICES.map((o) => o.value)
    for (const e of equipment) expect(known).toContain(e)
    expect(placeOf([...equipment].reverse())).toBe(place)
  })

  it('any other list is "Let me choose"; an empty or missing one is nothing', () => {
    expect(placeOf(['kettlebells'])).toBe('custom')
    expect(placeOf(['dumbbell'])).toBe('custom')
    expect(placeOf(['body-only', 'dumbbell', 'bands'])).toBe('custom')
    expect(placeOf([])).toBeNull()
    expect(placeOf(undefined)).toBeNull()
  })

  it('offers the three presets, then the full list', () => {
    expect(PLACE_OPTIONS.map((o) => o.value)).toEqual(['gym', 'dumbbells', 'none', 'custom'])
  })
})
