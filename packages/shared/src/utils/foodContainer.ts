// What an amount of food is shown in, from the three things known for certain: the unit of the
// serving, the first word of the serving, and whether there is a barcode. The name of the food is
// never read. Nothing is the usual answer, not a failure.

export type FoodContainerKind = 'bowl' | 'cup' | 'plate' | 'packet'

// The first word of a serving, in the app's languages.
const WORDS: Record<string, FoodContainerKind> = {
  bowl: 'bowl', bowls: 'bowl', bol: 'bowl', boles: 'bowl', 'tazón': 'bowl', tazones: 'bowl', cuenco: 'bowl', cuencos: 'bowl',
  cup: 'cup', cups: 'cup', mug: 'cup', mugs: 'cup', taza: 'cup', tazas: 'cup',
  plate: 'plate', plates: 'plate', plato: 'plate', platos: 'plate',
}

export function foodContainer(food: { barcode?: string | null; serving?: string | null; unit?: string | null }): FoodContainerKind | null {
  if (food.barcode) return 'packet'
  // "1 bowl", "1/2 cup (120 ml)": the amount in front is not the word.
  const word = (food.serving ?? '').trim().toLowerCase().replace(/^[\d.,/½¼¾\s]+/, '').split(/[\s(,]/)[0]
  if (WORDS[word]) return WORDS[word]
  return food.unit?.trim().toLowerCase() === 'ml' ? 'cup' : null
}
