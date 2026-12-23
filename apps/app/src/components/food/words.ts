import { formatLoggedAmount, formatNumber, i18n, servingBasis, amountForServings, type FoodPortion } from '@lyftr/shared'

export const whole = (n: number) => formatNumber(Math.round(n), { decimals: 0, grouped: true })
/** A weight of food, its unit never on the next line. */
export const grams = (n: number) => `${whole(n)}\u00a0g`

/** How much of the food this is, in words: "320 g", "1 cup", "2 servings". */
export function amountText(f: { servings: number; serving_size?: string; serving_quantity?: number; serving_unit?: 'g' | 'ml' | '' }): string {
  const basis = servingBasis({ serving_quantity: f.serving_quantity, serving_unit: f.serving_unit || undefined })
  if (basis) return `${formatNumber(amountForServings(f.servings || 1, basis))}\u00a0${basis.unit}`
  if ((f.servings || 1) === 1 && f.serving_size) return f.serving_size
  return formatLoggedAmount({ ...f, serving_unit: f.serving_unit || undefined })
}

export const portionLine = (f: FoodPortion) => i18n.t('food.add.line', { amount: amountText(f), kcal: whole(f.calories) })

export const kcalOf = (list: readonly { calories: number }[]) => list.reduce((n, f) => n + f.calories, 0)

/** A food as ui/FoodContainer asks about it. */
export const served = (f: { barcode?: string | null; serving_size?: string; serving_unit?: string }) =>
  ({ barcode: f.barcode, serving: f.serving_size, unit: f.serving_unit })
