import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { API_BASE } from './config'
import { trainedBefore } from './seedHelpers'

// C22: the charts on web. The react-native-svg ones read through ChartTooltip
// (https://www.w3.org/WAI/ARIA/apg/patterns/tooltip/); pictures say their figures in their names.
// Two weights older than anything another spec logs, so Home always lands on the first.
const OLDEST = { lbs: 181.5, daysAgo: 6 }
const NEXT = { lbs: 182.5, daysAgo: 5 }
// The weight page draws the average as a picture with its ends said in its name; it has no points to
// step through.
const WORKOUT = 'E2E Charts Push'
const WIDTHS = [320, 390, 768, 1024, 1280, 1920]
const DAY = 86400000

test.beforeAll(async ({ request, workerAuth }) => {
  const headers = { Authorization: `Bearer ${workerAuth.token}` }
  const weights = (await (await request.get(`${API_BASE}/weight?limit=100`, { headers })).json()).data ?? []
  for (const w of [OLDEST, NEXT]) {
    if (weights.some((l: { weight: number }) => l.weight === w.lbs)) continue
    const res = await request.post(`${API_BASE}/weight`, {
      headers, data: { weight: w.lbs, logged_at: new Date(Date.now() - w.daysAgo * DAY).toISOString() },
    })
    expect(res.ok()).toBeTruthy()
  }
  for (const daysAgo of [0, 1]) {
    const food = await request.post(`${API_BASE}/food`, {
      headers, data: { name: `E2E Charts Oats ${daysAgo}`, meal: 'breakfast', calories: 600, protein: 40, carbs: 70, fat: 12, logged_at: new Date(Date.now() - daysAgo * DAY).toISOString() },
    })
    expect(food.ok()).toBeTruthy()
  }
  // Home draws the volume trend from the third workout on.
  await trainedBefore(request, workerAuth.token)
  const workouts = (await (await request.get(`${API_BASE}/workouts?limit=100`, { headers })).json()).data ?? []
  if (workouts.some((w: { name: string }) => w.name === WORKOUT)) return
  const exId = (await (await request.get(`${API_BASE}/exercises?limit=1`, { headers })).json()).data[0].id
  // Started now, so it is the volume chart's last bar whatever other specs logged.
  const res = await request.post(`${API_BASE}/workouts`, {
    headers,
    data: {
      name: WORKOUT, duration: 1800, started_at: new Date().toISOString(),
      exercises: [{ exercise_id: exId, order_index: 0, notes: '', rest_seconds: 90, sets: [
        { set_number: 1, reps: 8, weight: 135 }, { set_number: 2, reps: 8, weight: 135 },
      ] }],
    },
  })
  expect(res.ok()).toBeTruthy()
})

const tip = (page: Page) => page.getByRole('tooltip')

test.describe('at 1280px', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('the weight trend says where it starts and ends', async ({ page }) => {
    await page.goto('/weight')
    await expect(page.getByRole('img', { name: /^Average of 7 days, from [\d.]+ on .+ to [\d.]+ on / })).toBeVisible()
  })

  test('the progress rack is read as numbers and its picture can be sent', async ({ page }, testInfo) => {
    await page.goto('/progress')
    const rack = page.getByTestId('lift-rack')
    // Each lift is one link saying its name, the weight really lifted and the reps.
    await expect(rack.getByRole('link', { name: /, [\d.,]+ lb, \d+ reps?$/ }).first()).toBeVisible()
    await expect(page.getByText('And all of it, stacked')).toBeVisible()
    await testInfo.attach('progress-1280.png', { body: await page.screenshot(), contentType: 'image/png' })
    await page.getByRole('button', { name: 'Share your bars' }).click()
    await expect(page.getByRole('img', { name: /^My bars, / })).toBeVisible()
    await expect(page.getByRole('switch', { name: 'Show weights' })).toBeVisible()
  })

})

for (const width of WIDTHS) {
  test(`the nutrition macro history stays inside its card at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/nutrition')
    await page.getByRole('button', { name: 'Trends', exact: true }).click()
    const chart = page.getByRole('img', { name: 'Macro history' })
    await expect(chart).toBeVisible()
    await chart.focus()
    await page.keyboard.press('End')
    await expect(tip(page)).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    const [c, t] = [(await chart.boundingBox())!, (await tip(page).boundingBox())!]
    expect(c.x + c.width).toBeLessThanOrEqual(width)
    expect(t.x + t.width).toBeLessThanOrEqual(width)
    expect(await chart.evaluate(el => {
      const card = el.closest('[class*="rounded"]')!.getBoundingClientRect()
      return el.getBoundingClientRect().right <= card.right + 1
    })).toBe(true)
  })
}
