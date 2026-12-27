import type { Locator, Page } from '@playwright/test'

/** A sideways drag over the plate: 1 goes to the next exercise, -1 to the one before. */
export async function swipeExercise(page: Page, gym: Locator, direction: 1 | -1) {
  const area = (await gym.getByTestId('gym-swipe').boundingBox())!
  const [left, right] = [area.x + 30, area.x + area.width - 30]
  // Over the plate: a mouse, unlike a finger, still clicks a button its drag began on.
  const y = area.y + area.height / 2
  await page.mouse.move(direction > 0 ? right : left, y)
  await page.mouse.down()
  await page.mouse.move(direction > 0 ? left : right, y, { steps: 8 })
  await page.mouse.up()
}
