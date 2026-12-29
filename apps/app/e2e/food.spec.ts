import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { API_BASE as API } from './config'
import { mealRow, openMeal } from './foodHelpers'
import { localDay, localNoon } from './days'

// The food flows ported from web/e2e/food.spec.ts (C27). The Vite app lived at /food; the
// Expo app's routes are /nutrition and /nutrition/log (/food/* redirects, see the last test).
// Where the old spec reached for recharts classes, Tailwind classes or `.divide-y > div`,
// this one uses roles, aria-pressed, accessible names and links. Layout, axe, keyboard and
// CLS live in nutrition.spec.ts and are not repeated here.
// Scanner coverage is open/close against Chromium's synthetic fake camera only. Barcode
// decoding is not covered: whether expo-camera decodes on web is unverified.
const SEED_PREFIX = 'E2EFood'
// Local calendar date, the same day the app computes for "today".
const today = localDay()
// Local noon -> UTC ISO, the same anchor the app uses for a picked day.
const todayNoon = localNoon()

type Row = { id: number; name: string }

let authToken: string
let seedFoodIds: number[] = []

const SEARCH = 'Food, brand or calories'
const searchBox = (page: Page) => page.getByPlaceholder(SEARCH).locator('visible=true')
// A food of an open meal: the name and the amount, the calories at the end.
const diaryRow = (page: Page, name: string) => page.getByTestId('food-entry').filter({ hasText: name }).locator('visible=true')
const stubSearch = (page: Page, data: unknown[] = []) =>
  page.route('**/api/v1/food/search**', (route) => route.fulfill({ json: { data } }))
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }).locator('visible=true')
const isDiary = (u: URL) => u.pathname === '/nutrition'

async function createLog(page: Page, name: string, meal: string, kcal = 100) {
  const res = await page.request.post(`${API}/food`, {
    headers: { Authorization: `Bearer ${authToken}` },
    data: { name, meal, calories: kcal, protein: 5, carbs: 15, fat: 3, logged_at: todayNoon, logged_on: today },
  })
  expect(res.ok()).toBeTruthy()
  return (await res.json()).data as Row
}

test.describe('Food', () => {
  test.beforeAll(async ({ request, workerAuth }) => {
    authToken = workerAuth.token
    const h = { Authorization: `Bearer ${authToken}` }
    // beforeAll runs once per project on the shared worker user, so top up rather than
    // duplicate (the fresh-per-run account already makes a wipe unnecessary).
    seedFoodIds = []
    const have = ((await (await request.get(`${API}/food?date=${today}`, { headers: h })).json()).data ?? []) as Row[]
    for (const meal of ['breakfast', 'lunch', 'snacks']) {
      const name = `${SEED_PREFIX}-${meal}`
      const found = have.find((e) => e.name === name)
      if (found) { seedFoodIds.push(found.id); continue }
      const r = await request.post(`${API}/food`, {
        headers: h,
        data: { name, meal, calories: 300, protein: 20, carbs: 40, fat: 10, logged_at: todayNoon, logged_on: today },
      })
      seedFoodIds.push((await r.json()).data.id)
    }
    const saved = ((await (await request.get(`${API}/food/saved`, { headers: h })).json()).data ?? []) as Row[]
    if (!saved.some((s) => s.name === `${SEED_PREFIX}-saved`)) {
      await request.post(`${API}/food/saved`, {
        headers: h,
        data: { name: `${SEED_PREFIX}-saved`, calories: 200, protein: 15, carbs: 25, fat: 8, serving_size: '100g' },
      })
    }
  })

  test.beforeEach(async ({ page }) => {
    await page.goto('/nutrition')
    await expect(page.getByRole('main')).toBeVisible()
  })

  // --- The day ------------------------------------------------------------------------

  test('each meal stands once, with what was in it, and opens where it stands', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
    for (const meal of ['breakfast', 'lunch', 'snacks'] as const) {
      await expect(mealRow(page, meal).getByText(new RegExp(`${SEED_PREFIX}-${meal}`))).toBeVisible()
      await expect(diaryRow(page, `${SEED_PREFIX}-${meal}`)).toHaveCount(0)
      await openMeal(page, meal)
      await expect(diaryRow(page, `${SEED_PREFIX}-${meal}`)).toBeVisible()
    }
  })

  test('the day before has none of today, and only it has a way on', async ({ page }) => {
    await expect(mealRow(page, 'breakfast').getByText(new RegExp(SEED_PREFIX))).toBeVisible()
    await expect(button(page, 'Next day')).toBeDisabled()
    await button(page, 'Previous day').click()
    await expect(page.getByRole('heading', { name: 'Yesterday' })).toBeVisible()
    await expect(page.getByText(`${SEED_PREFIX}-breakfast`).locator('visible=true').and(page.getByTestId('food-entry'))).toHaveCount(0)
    await button(page, 'Next day').click()
    await expect(mealRow(page, 'breakfast').getByText(new RegExp(SEED_PREFIX))).toBeVisible()
  })

  test('over time is behind the number: a bowl for each day, and longer ranges', async ({ page }) => {
    await page.getByTestId('day-figure').click()
    await page.getByRole('dialog').getByText('Food over time').click()
    await expect(page.getByRole('heading', { name: /kcal a day/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /nothing written down/ }).first()).toBeVisible()
    for (const range of ['Month', '3 months', '2 weeks']) {
      await button(page, range).click()
      await expect(button(page, range)).toHaveAttribute('aria-pressed', 'true')
    }
    await page.getByRole('button', { name: /nothing written down/ }).last().click()
    await expect(page).toHaveURL(/\/nutrition$/)
    await expect(page.getByTestId('day-figure').locator('visible=true').or(page.getByRole('button', { name: 'Next day' }))).not.toHaveCount(0)
  })

  test('the targets are changed from the number too', async ({ page }) => {
    await page.getByTestId('day-figure').click()
    await page.getByRole('dialog').getByText('Change targets').click()
    await expect(page.getByRole('dialog').getByText('Daily targets')).toBeVisible()
  })

  test('Add food opens the adding page', async ({ page }) => {
    await button(page, 'Add food').click()
    await expect(page).toHaveURL(/\/nutrition\/log/)
  })

  // --- Log flow -----------------------------------------------------------------------

  // @mobile: logging food is a core on-phone action, smoked at phone viewport.
  test('write down a food: it is on the day, and kept under Mine', { tag: '@mobile' }, async ({ page }) => {
    const name = `E2ELog-${Date.now()}`
    await stubSearch(page)
    await page.goto(`/nutrition/log?meal=breakfast&date=${today}`)
    await searchBox(page).fill(name)
    await button(page, new RegExp(`Create .${name}`)).click()
    await page.getByLabel('Calories').fill('410')
    await button(page, 'Add 410 kcal').click()
    await page.waitForURL(isDiary)
    await openMeal(page, 'breakfast')
    await expect(diaryRow(page, name)).toBeVisible()

    await page.goto('/nutrition/log')
    await button(page, /^All your food/).click()
    await button(page, 'Mine').click()
    await expect(page.getByText(name, { exact: true })).toBeVisible()
  })

  test('a typed number is added in one tap, and Undo takes it away', async ({ page }) => {
    await page.goto(`/nutrition/log?meal=dinner&date=${today}`)
    await searchBox(page).fill('437')
    await button(page, /Add 437 kcal/).click()
    await page.waitForURL(isDiary)
    await openMeal(page, 'dinner')
    await expect(diaryRow(page, '437 kcal')).toBeVisible()
    await button(page, 'Undo').click()
    await expect(diaryRow(page, '437 kcal')).toHaveCount(0)
  })

  test('several foods in a row, then Done', { tag: '@mobile' }, async ({ page }) => {
    const names = [`E2ETray-a-${Date.now()}`, `E2ETray-b-${Date.now()}`]
    await stubSearch(page, names.map((name) => ({ name, calories: 100, protein: 1, carbs: 2, fat: 3, fiber: 0, serving_size: '1 cup', source: 'saved' })))
    await page.goto(`/nutrition/log?meal=lunch&date=${today}`)
    await searchBox(page).fill('tray')
    for (const name of names) await button(page, `Take ${name}`).click()
    await button(page, 'Done, 200 kcal added').click()
    await page.waitForURL(isDiary)
    await openMeal(page, 'lunch')
    for (const name of names) await expect(diaryRow(page, name)).toBeVisible()
  })

  // #171: the search index has only per-100ml figures for many oils. A packet is read again in
  // full before it is taken, then the amount is typed in the pack's own unit.
  test('logs a tablespoon of oil, not half of 100 ml', { tag: '@mobile' }, async ({ page }) => {
    const hit = {
      name: 'Olive Oil', brand: 'Thrive Market', calories: 800, protein: 0, carbs: 0,
      fat: 93.3, fiber: 0, serving_size: '100 ml', serving_quantity: 100,
      serving_unit: 'ml', barcode: '0085239033265', source: 'off',
    }
    await stubSearch(page, [hit])
    await page.route('**/api/v1/food/barcode/**', (route) => route.fulfill({
      json: { data: { ...hit, calories: 120, fat: 14, serving_size: '1 Tbsp (15 ml)', serving_quantity: 15 } },
    }))
    await page.goto('/nutrition/log')
    await searchBox(page).fill('olive oil')
    await page.getByText('Olive Oil', { exact: true }).click()

    await button(page, /Type it$/).click()
    const amount = page.getByLabel('Amount, ml')
    await expect(amount).toHaveValue('15')
    await button(page, /^120 kcal/).click()
    await expect(page.getByText('120', { exact: true })).toBeVisible()
    await amount.fill('5')
    await expect(page.getByText('40', { exact: true })).toBeVisible()
    await expect(page.getByText(/0\.33 servings/)).toBeVisible()
  })

  test('too many searches say so, and writing it down still works', async ({ page }) => {
    await page.route('**/api/v1/food/search**', (route) => route.fulfill({ status: 429, body: 'Too Many Requests' }))
    await page.goto('/nutrition/log')
    await searchBox(page).fill('pizza')
    await expect(page.getByText('Too many searches just now')).toBeVisible()
    await button(page, 'Create').click()
    await expect(page.getByText('Your own food')).toBeVisible()
  })

  test('?edit= opens the entry in its sheet over the day, and Save keeps it', async ({ page }) => {
    const row = await createLog(page, `E2EEdit-${Date.now()}`, 'dinner', 200)
    await page.goto(`/nutrition/log?edit=${row.id}`)
    await page.waitForURL(isDiary)
    await button(page, 'Save').click()
    await expect(page.getByText('Entry updated')).toBeVisible()
    await openMeal(page, 'dinner')
    await expect(diaryRow(page, row.name)).toBeVisible()
  })

  test('the bin removes an entry at once, and it stays gone after a reload', async ({ page }) => {
    const row = await createLog(page, `E2ELog-del-${Date.now()}`, 'snacks')
    await page.reload()
    await openMeal(page, 'snacks')
    await diaryRow(page, row.name).click()
    await button(page, 'Delete entry').click()
    await expect(diaryRow(page, row.name)).toHaveCount(0)
    await page.reload()
    await openMeal(page, 'snacks')
    await openMeal(page, 'breakfast')
    await expect(diaryRow(page, `${SEED_PREFIX}-breakfast`)).toBeVisible()
    await expect(diaryRow(page, row.name)).toHaveCount(0)
  })

  // Favouriting is not a side effect of logging, and unstarring reaches the server (#115).
  test('a star in the amount sheet favorites without logging, and unstars', async ({ page }) => {
    await page.goto('/nutrition/log')
    await button(page, /^All your food/).click()
    await page.getByText(`${SEED_PREFIX}-saved`, { exact: true }).click()
    await button(page, `Remove ${SEED_PREFIX}-saved from favorites`).click()
    await expect(button(page, `Add ${SEED_PREFIX}-saved to favorites`)).toBeVisible()
    await button(page, `Add ${SEED_PREFIX}-saved to favorites`).click()
    await expect(button(page, `Remove ${SEED_PREFIX}-saved from favorites`)).toBeVisible()
    await page.goto('/nutrition')
    await expect(mealRow(page, 'breakfast')).toBeVisible()
    await expect(page.getByTestId(/^meal-/).getByText(`${SEED_PREFIX}-saved`)).toHaveCount(0)
  })

  // --- Barcode scanner ----------------------------------------------------------------

  test('Scan is not offered where the browser has no camera API (plain http)', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true }))
    await page.goto('/nutrition/log')
    await expect(page.getByPlaceholder(SEARCH)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Scan barcode' })).toHaveCount(0)
  })

  // The Chromium fake camera (launch flags in playwright.config.ts, chromium project only) plus a granted permission, so the
  // scanner shows its live view (reticle and hint) instead of the permission-denied panel.
  test.describe('scanner with a fake camera', () => {
    test.use({ permissions: ['camera'] })

    test('Scan opens the scanner overlay with a close button', { tag: '@mobile' }, async ({ page, browserName }) => {
      test.slow()
      await page.goto('/nutrition/log')
      await page.getByRole('button', { name: /scan/i }).click()
      await expect(page.getByRole('button', { name: 'Close scanner' })).toBeVisible()
      // The fake-device flags are Chromium's, set on that project only; WebKit (the mobile project) has no camera to
      // grant, so it shows the permission panel instead of the live view.
      if (browserName === 'chromium') await expect(page.getByText('Point at a barcode').or(page.getByText('May Lyftr use the camera?'))).toBeVisible()
    })

    test('Close scanner returns to the search phase', { tag: '@mobile' }, async ({ page }) => {
      await page.goto('/nutrition/log')
      await page.getByRole('button', { name: /scan/i }).click()
      await page.getByRole('button', { name: 'Close scanner' }).click()
      await expect(searchBox(page)).toBeVisible()
    })
  })

  // --- Legacy URLs --------------------------------------------------------------------

  test('the old /food and /food/log URLs land on the nutrition screens', async ({ page }) => {
    await page.goto('/food')
    await page.waitForURL(isDiary)
    await page.goto('/food/log')
    await page.waitForURL((u) => u.pathname === '/nutrition/log')
    await expect(searchBox(page)).toBeVisible()
  })

  // NOTE: the API-contract tests were moved to Go integration tests
  // (controllers/food_test.go) before this port; only the UI tests above remain.
})
