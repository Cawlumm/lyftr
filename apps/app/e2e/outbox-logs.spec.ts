import type { APIRequestContext, Page } from '@playwright/test'
import { openMeal } from './foodHelpers'
import { test, expect } from './fixtures'
import { API_BASE as API } from './config'
import { blackholeUntilSignal, lostResponse } from './faults'

// Weigh-ins and food logs saved with no answer from the server (the sibling of outbox.spec.ts,
// which does the same for a finished workout): kept on the phone, shown in their list with the
// not-uploaded icon, counted in the day's totals, and uploaded exactly once.
//
// Faults are a black hole and a swallowed response, never a stopped server (CLAUDE.md,
// "Failing Requests"). Only the POST is held: the page's own reads must still answer, or the
// diary would never draw. Where a test needs the upload to run it ends the fault and reloads: the
// app start is an upload trigger. The request a black hole held stays held, as on a phone that
// lost it.
const FOOD = 'E2E Outbox Food'
const FOOD_KCAL = 250
const WEIGHT_NOTE = 'E2E outbox weigh-in'
// Far from the days other specs seed: a weigh-in is one row per day.
const WEIGH_DAY = (() => {
  const d = new Date(Date.now() - 200 * 86400000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
})()
const _now = new Date()
const pad = (n: number) => String(n).padStart(2, '0')
const today = `${_now.getFullYear()}-${pad(_now.getMonth() + 1)}-${pad(_now.getDate())}`

let token: string
const auth = () => ({ Authorization: `Bearer ${token}` })

const savedFood = async (request: APIRequestContext) => {
  const r = await request.get(`${API}/food?date=${today}`, { headers: auth() })
  return ((await r.json()).data ?? []).filter((l: { name: string }) => l.name === FOOD)
}
const savedWeights = async (request: APIRequestContext) => {
  const r = await request.get(`${API}/weight?limit=100`, { headers: auth() })
  return ((await r.json()).data ?? []).filter((w: { notes?: string }) => w.notes === WEIGHT_NOTE)
}
const kcalToday = async (request: APIRequestContext) =>
  (await (await request.get(`${API}/food/stats?date=${today}`, { headers: auth() })).json()).data.total_calories as number

// Saves this phone still holds. A lost response leaves one here while the diary already shows
// the server's row: a pending entry whose client_id is in the server list is not drawn twice.
const queued = (page: Page) =>
  page.evaluate(() => (JSON.parse(window.localStorage.getItem('lyftr_log_outbox') ?? '[]') as unknown[]).length)

const clean = async (request: APIRequestContext) => {
  for (const l of await savedFood(request)) await request.delete(`${API}/food/${l.id}`, { headers: auth() })
  for (const w of await savedWeights(request)) await request.delete(`${API}/weight/${w.id}`, { headers: auth() })
}

const stubSearch = (page: Page) =>
  page.route('**/api/v1/food/search**', (route) => route.fulfill({
    json: { data: [{ name: FOOD, calories: FOOD_KCAL, protein: 10, carbs: 30, fat: 5, fiber: 2, serving_size: '1 bowl', source: 'off' }] },
  }))

// A waiting food marks its meal; opened, its own row carries the mark.
const anyFoodMark = /^(food|meal)-status-pending$/

const logFood = async (page: Page) => {
  await stubSearch(page)
  await page.goto(`/nutrition/log?meal=breakfast&date=${today}`)
  await page.getByPlaceholder('Food, brand or calories').locator('visible=true').fill('outbox')
  await page.getByText(FOOD, { exact: true }).click()
  await page.getByRole('button', { name: 'Add to Breakfast', exact: true }).click()
}

const logWeight = async (page: Page) => {
  await page.goto('/weight')
  await expect(page.getByRole('main')).toBeVisible()
  // Nothing weighed yet, today's number or yesterday's: each has a way into the same sheet.
  await page.getByRole('button', { name: /^(Enter my weight|Weigh in again)$|Type it$/ }).locator('visible=true').first().click()
  // Named by its title and the line under it.
  const sheet = page.getByRole('dialog', { name: /^(Weigh in|Weight)\b/ })
  // Pressed on the number itself, the sheet opens on the keys; from a button, on the number. Wait for
  // either before asking which: a count taken while the sheet is still coming is always 0.
  const box = sheet.getByRole('textbox', { name: /^weight/ })
  const type = sheet.getByRole('button', { name: /Type it$/ })
  await expect(box.or(type).first()).toBeVisible()
  if (await box.count() === 0) await type.click()
  await sheet.getByRole('textbox', { name: /^weight/ }).fill('171.3')
  await page.getByRole('button', { name: /^Today/ }).click()
  await page.locator('input[type="date"]').fill(WEIGH_DAY)
  await page.getByRole('button', { name: 'Add a note' }).click()
  await page.getByPlaceholder(/morning/).fill(WEIGHT_NOTE)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
}

test.describe('Saving food and weight without signal', () => {
  test.beforeAll(({ workerAuth }) => { token = workerAuth.token })
  test.beforeEach(async ({ request }) => { await clean(request) })
  test.afterEach(async ({ request }) => { await clean(request) })

  test('a food log in a black hole shows in the diary, counts in the day, survives reload and uploads once', async ({ page, request }) => {
    const before = await kcalToday(request)
    // The day shows each meal's sum on its row.
    const breakfast = ((await (await request.get(`${API}/food?date=${today}`, { headers: auth() })).json()).data ?? [])
      .filter((l: { meal: string }) => l.meal === 'breakfast').reduce((n: number, l: { calories: number }) => n + l.calories, 0)
    const signal = await blackholeUntilSignal(page, '**/api/v1/food')
    await logFood(page)

    await page.waitForURL((u) => u.pathname === '/nutrition', { timeout: 15000 })
    await expect(page.getByTestId('meal-status-pending')).toBeVisible()
    await expect(page.getByText('Saved on this phone')).toBeVisible({ timeout: 10000 })
    // Counted in the day while it waits.
    await expect(page.getByRole('button', { name: new RegExp(`^Breakfast, ${Math.round(breakfast + FOOD_KCAL).toLocaleString('en-US')} kcal, .*Not uploaded$`) })).toBeVisible()

    // Still silent after a reload: the row is still there, and the server has nothing.
    await page.reload()
    await openMeal(page, 'breakfast')
    await expect(page.getByTestId('food-status-pending')).toBeVisible()
    await expect(page.getByText(FOOD, { exact: true }).locator('visible=true')).toBeVisible()
    expect(await savedFood(request)).toHaveLength(0)

    // Signal returns; the app start uploads it by itself.
    signal()
    await page.reload()
    await expect(page.getByTestId(anyFoodMark)).toHaveCount(0, { timeout: 20000 })
    await expect.poll(async () => (await savedFood(request)).length).toBe(1)
    await openMeal(page, 'breakfast')
    await expect(page.getByTestId('food-entry').filter({ hasText: FOOD })).toBeVisible()
    expect(await kcalToday(request)).toBe(before + FOOD_KCAL)
  })

  test('a lost response does not double a food log', async ({ page, request }) => {
    lostResponse(page, '**/api/v1/food**')
    await logFood(page)

    await page.waitForURL((u) => u.pathname === '/nutrition', { timeout: 15000 })
    // The server did commit it: only the answer was lost. The phone still holds the save, and
    // the diary shows the row once, as saved.
    await expect.poll(async () => (await savedFood(request)).length).toBe(1)
    await expect.poll(() => queued(page)).toBe(1)
    await openMeal(page, 'breakfast')
    await expect(page.getByTestId('food-entry').filter({ hasText: FOOD })).toHaveCount(1)
    await expect(page.getByTestId(anyFoodMark)).toHaveCount(0)

    await page.unroute('**/api/v1/food**')
    await page.reload()
    await expect.poll(() => queued(page), { timeout: 20000 }).toBe(0)
    await expect(page.getByTestId(anyFoodMark)).toHaveCount(0)
    expect(await savedFood(request)).toHaveLength(1)
  })

  test('a weigh-in in a black hole shows pending and uploads once', async ({ page, request }) => {
    const signal = await blackholeUntilSignal(page, '**/api/v1/weight')
    await logWeight(page)

    await expect(page.getByTestId('weight-status-pending')).toBeVisible({ timeout: 15000 })
    await expect(page.getByText('Saved on this phone')).toBeVisible({ timeout: 10000 })
    expect(await savedWeights(request)).toHaveLength(0)

    await page.reload()
    await expect(page.getByTestId('weight-status-pending')).toBeVisible()

    signal()
    await page.reload()
    await expect(page.getByTestId('weight-status-pending')).toHaveCount(0, { timeout: 20000 })
    await expect.poll(async () => (await savedWeights(request)).length).toBe(1)
    // Filed under the day picked at save, wherever the phone was when it uploaded.
    expect((await savedWeights(request))[0].logged_on).toBe(WEIGH_DAY)
  })

  test('a food log deleted while its retry waits is not brought back', async ({ page, request }) => {
    lostResponse(page, '**/api/v1/food**')
    await logFood(page)

    await page.waitForURL((u) => u.pathname === '/nutrition', { timeout: 15000 })
    await expect.poll(async () => (await savedFood(request)).length).toBe(1)
    await expect.poll(() => queued(page)).toBe(1)
    // Deleted elsewhere (the web, another phone) while this phone still holds the save.
    const [l] = await savedFood(request)
    expect((await request.delete(`${API}/food/${l.id}`, { headers: auth() })).ok()).toBe(true)

    await page.unroute('**/api/v1/food**')
    await page.reload()
    await expect.poll(() => queued(page), { timeout: 20000 }).toBe(0)
    await expect(page.getByTestId(anyFoodMark)).toHaveCount(0)
    expect(await savedFood(request)).toHaveLength(0)
  })
})
