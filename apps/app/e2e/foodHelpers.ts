import { expect, type Page } from '@playwright/test'

// A meal of the food day: its own row, and opening it where it stands.
export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snacks'

export const mealRow = (page: Page, meal: Meal) => page.getByTestId(`meal-${meal}`).locator('visible=true')

/** Opens a meal that has food in it, so its entries show. */
export async function openMeal(page: Page, meal: Meal) {
  const row = mealRow(page, meal).getByRole('button', { name: new RegExp(`^${meal}, (?!nothing yet)`, 'i') }).first()
  await expect(row).toBeVisible()
  if (await row.getAttribute('aria-expanded') !== 'true') await row.click()
}
