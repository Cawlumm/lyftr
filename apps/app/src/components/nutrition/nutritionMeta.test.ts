import { i18n } from '@lyftr/shared'
import { MEALS, mealLabel } from './nutritionMeta'

describe('nutritionMeta', () => {
  afterEach(async () => { await i18n.changeLanguage('en') })

  it('labels every meal', () => {
    expect(MEALS.map(mealLabel)).toEqual(['Breakfast', 'Lunch', 'Dinner', 'Snacks'])
  })

  it('labels every meal in Spanish after a language switch', async () => {
    await i18n.changeLanguage('es')
    expect(MEALS.map(mealLabel)).toEqual(['Desayuno', 'Almuerzo', 'Cena', 'Tentempiés'])
  })

  it('renders an unknown meal blank, not as its catalog key', () => {
    expect(mealLabel('xyz' as never)).toBe('')
  })
})
