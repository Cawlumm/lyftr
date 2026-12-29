import { i18n, type FoodLog } from '@lyftr/shared'

export type Meal = FoodLog['meal']

export const MEALS: readonly Meal[] = ['breakfast', 'lunch', 'dinner', 'snacks']

// A meal outside the list renders blank, not as the raw catalog key.
export const mealLabel = (meal: Meal): string => (MEALS.includes(meal) ? i18n.t(`food.meal.${meal}`) : '')
