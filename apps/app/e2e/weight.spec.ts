import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { API_BASE as API } from './config'
import { cleanupSeed } from './seedHelpers'

// The weight flows ported from web/e2e/weight.spec.ts (C28). The routes are unchanged
// (/weight, /weight/:id). Where the old spec read a `.card` class or a Tailwind class for the
// selected period, this one uses roles, aria-pressed and links. Layout, axe, keyboard and CLS
// live in weight-layout.spec.ts and are not repeated here.
const SEED_WEIGHT_NOTE = 'E2E seed weight'
const FORM_WEIGHT_NOTE = 'E2E form weight test'

let authToken: string
let seedWeightIds: number[] = []

const history = (page: Page) => page.getByText('Every weigh-in', { exact: true }).locator('visible=true')
const rows = (page: Page) => page.getByTestId('weight-row').locator('visible=true')
const again = (page: Page) => page.getByRole('button', { name: 'Weigh in again', exact: true }).locator('visible=true')
const sheetOf = (page: Page) => page.getByRole('dialog', { name: 'Weigh in' })

// A mouse and a keyboard type into an ordinary field behind the number.
async function typeWeight(page: Page, value: string) {
  const sheet = sheetOf(page)
  await sheet.getByRole('button', { name: /Type it$/ }).click()
  await sheet.getByRole('textbox', { name: /^weight/ }).fill(value)
  await page.getByRole('button', { name: 'Done', exact: true }).click()
}
const weightHeading = (page: Page) => page.getByRole('heading', { name: 'Progress', exact: true })

test.describe('Weight', () => {
  test.beforeAll(async ({ request, workerAuth }) => {
    authToken = workerAuth.token
    const headers = { Authorization: `Bearer ${authToken}` }

    // Idempotent seed (beforeAll runs in both projects on the shared workers:1 user).
    seedWeightIds = []
    await cleanupSeed(request, authToken, `${API}/weight?limit=100`, `${API}/weight`, (w) => w.notes === SEED_WEIGHT_NOTE)

    // Entries at -7d, -3d and today so the history and the period selector have data.
    for (const daysAgo of [7, 3, 0]) {
      const date = new Date(Date.now() - daysAgo * 86400000)
      date.setHours(12, 0, 0, 0)
      const r = await request.post(`${API}/weight`, {
        headers,
        data: { weight: 175 - daysAgo, notes: SEED_WEIGHT_NOTE, logged_at: date.toISOString() },
      })
      const rb = await r.json()
      if (rb.data?.id) seedWeightIds.push(rb.data.id)
    }
  })

  test.afterAll(async ({ request }) => {
    const headers = { Authorization: `Bearer ${authToken}` }
    for (const id of seedWeightIds) await request.delete(`${API}/weight/${id}`, { headers })

    // Serial: SQLite is single-writer and drops bulk Promise.all requests under load.
    const list = await request.get(`${API}/weight?limit=100`, { headers })
    const toDelete = ((await list.json()).data ?? []).filter((w: { notes?: string }) => w.notes === FORM_WEIGHT_NOTE)
    for (const w of toDelete) await request.delete(`${API}/weight/${w.id}`, { headers })
  })

  test.beforeEach(async ({ page }) => {
    await page.goto('/weight')
    await expect(page.getByRole('main')).toBeVisible()
  })

  // Today is seeded, so the page says today's number and offers to weigh in again.
  test('page loads with today said and every weigh-in', async ({ page }) => {
    await expect(weightHeading(page)).toBeVisible()
    await expect(again(page)).toBeVisible()
    await expect(history(page)).toBeVisible({ timeout: 5000 })
    await expect(rows(page).first()).toBeVisible()
  })

  test('the range switches the trend without a crash', async ({ page }) => {
    for (const range of ['Month', 'Year', 'All', '3 months']) {
      const button = page.getByRole('button', { name: range, exact: true }).locator('visible=true')
      await button.click()
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      await expect(weightHeading(page)).toBeVisible()
    }
  })

  test('a weigh-in for another day is saved with its note and its tenth', { tag: '@mobile' }, async ({ page }) => {
    const testDate = new Date(Date.now() - 14 * 86400000).toISOString().split('T')[0]
    await again(page).click()
    const sheet = sheetOf(page)
    await sheet.getByRole('button', { name: /^Today/ }).click()
    await sheet.locator('input[type="date"]').fill(testDate)
    await sheet.getByRole('button', { name: 'Add a note' }).click()
    await sheet.getByPlaceholder(/morning/).fill(FORM_WEIGHT_NOTE)
    await typeWeight(page, '170.4')

    const [post] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/weight') && r.request().method() === 'POST'),
      sheet.getByRole('button', { name: 'Save', exact: true }).click(),
    ])
    expect(post.ok()).toBeTruthy()
    expect(post.request().postDataJSON().weight).toBe(170.4)
  })

  test('a second weigh-in of a day is asked about first', async ({ page }) => {
    await again(page).click()
    await sheetOf(page).getByRole('button', { name: 'Save', exact: true }).click()
    const asked = page.getByRole('dialog', { name: 'You already did today' })
    await expect(asked.getByRole('button', { name: 'Use the new one' })).toBeVisible()
    await expect(asked.getByRole('button', { name: 'Keep the first one' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(asked).toHaveCount(0)
  })

  test('a weigh-in opens in a sheet, is removed with Undo and comes back', async ({ page }) => {
    const before = await rows(page).count()
    await rows(page).nth(1).click()
    await page.getByRole('dialog').getByRole('button', { name: /^Remove / }).click()
    await expect(rows(page)).toHaveCount(before - 1)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(rows(page)).toHaveCount(before)
  })

  test('weight detail delete removes entry and returns to list', async ({ page }) => {
    // A dedicated entry made through the API so the URL is known.
    const r = await page.request.post(`${API}/weight`, {
      headers: { Authorization: `Bearer ${authToken}` },
      data: { weight: 999, notes: 'E2E delete target', logged_at: new Date(Date.now() - 30 * 86400000).toISOString() },
    })
    const { data } = await r.json()

    await page.goto(`/weight/${data.id}`)
    await expect(page.getByText('Weight entry', { exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Delete entry' }).click()
    const sheet = page.getByRole('dialog', { name: 'Delete entry?' })
    await expect(sheet.getByText(/permanently deleted/i)).toBeVisible({ timeout: 3000 })
    await sheet.getByRole('button', { name: 'Delete', exact: true }).click()
    await page.waitForURL('/weight', { timeout: 5000 })
    await expect(weightHeading(page)).toBeVisible()
  })

  // A delete in flight cannot be dismissed. ConfirmSheet refuses Escape and Cancel while
  // busy, and its own unit test proves that; this proves the page does not wire a second
  // handler that ignores `busy` (the failure would then land with nowhere to be shown).
  test('a delete in flight cannot be dismissed into silence', async ({ page }) => {
    const headers = { Authorization: `Bearer ${authToken}` }
    const r = await page.request.post(`${API}/weight`, {
      headers,
      data: { weight: 998, notes: 'E2E in-flight target', logged_at: new Date(Date.now() - 31 * 86400000).toISOString() },
    })
    const { data } = await r.json()

    await page.goto(`/weight/${data.id}`)
    await expect(page.getByText('Weight entry', { exact: true })).toBeVisible()

    // DELETE only, and only once the page is up: the detail loads from the URL it deletes.
    await page.route(`**/api/v1/weight/${data.id}`, (route) =>
      route.request().method() === 'DELETE' ? undefined : route.fallback())

    await page.getByRole('button', { name: 'Delete entry' }).click()
    const sheet = page.getByRole('dialog', { name: 'Delete entry?' })
    await expect(sheet).toBeVisible()
    await sheet.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(sheet.getByRole('button', { name: 'Deleting…' })).toBeDisabled()

    await page.keyboard.press('Escape')
    await expect(sheet.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    // Checked after the Cancel assertion so the Escape has had a render to take effect in.
    await expect(sheet).toBeVisible()

    await page.unroute(`**/api/v1/weight/${data.id}`)
    await page.request.delete(`${API}/weight/${data.id}`, { headers })
  })
})
