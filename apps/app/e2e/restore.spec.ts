import type { APIRequestContext, Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { API_BASE } from './config'
import { localDay, localNoon } from './days'
import { finishOnboarding, registerFreshUser, signInAs, type FreshUser } from './onboardingHelpers'
import { noHorizontalScroll } from './widths'

// A JSON export put back through the real UI. Two accounts of its own: a restore into the worker's
// account would leave rows there that other files do not expect.
test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 } })

const PROGRAM = 'E2E Restored Program'
const WORKOUT = 'E2E Restored Workout'
const FOOD = 'E2E Restored Oats'
const UNSURE = /we don't know if it finished/

let exported: string

async function account(request: APIRequestContext, label: string): Promise<FreshUser> {
  const user = await registerFreshUser(request, label)
  await finishOnboarding(request, user.token)
  return user
}

test.beforeAll(async ({ request }) => {
  const { token } = await account(request, 'restore-from')
  const headers = { Authorization: `Bearer ${token}` }
  const today = localDay()
  const todayNoon = localNoon()
  const rows: [string, object][] = [
    ['programs', { name: PROGRAM, notes: '', days: [] }],
    ['workouts', { name: WORKOUT, duration: 1800, started_at: todayNoon, exercises: [] }],
    ['weight', { weight: 187, logged_at: todayNoon, logged_on: today }],
    ['food', { name: FOOD, meal: 'breakfast', calories: 600, protein: 40, carbs: 70, fat: 12, logged_at: todayNoon, logged_on: today }],
  ]
  for (const [path, data] of rows) expect((await request.post(`${API_BASE}/${path}`, { headers, data })).ok(), path).toBeTruthy()
  exported = await (await request.get(`${API_BASE}/export`, { headers })).text()
})

const main = (page: Page) => page.getByRole('main')
const shown = (page: Page, text: string | RegExp) => main(page).getByText(text).filter({ visible: true }).first()
const button = (page: Page, name: string) => main(page).getByRole('button', { name, exact: true }).filter({ visible: true })
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name, exact: true })

async function choose(page: Page, text: string, from = 'Choose an export (JSON)') {
  const chooser = page.waitForEvent('filechooser')
  await main(page).getByRole('button', { name: from }).filter({ visible: true }).click()
  await (await chooser).setFiles({ name: 'lyftr-export.json', mimeType: 'application/json', buffer: Buffer.from(text) })
  await expect(shown(page, 'lyftr-export.json')).toBeVisible()
}

async function openWeight(page: Page) {
  await tab(page, 'Progress').click()
  if (new URL(page.url()).pathname !== '/weight') await button(page, 'Body weight').click()
  await expect(page).toHaveURL(/\/weight$/)
}

test('pages opened before a restore show its rows after it, without a reload', async ({ page, request }) => {
  await signInAs(page, await account(request, 'restore-into'))
  await page.goto('/')
  let loads = 0
  page.on('load', () => { loads++ })

  await tab(page, 'Train').click()
  await expect(page).toHaveURL(/\/programs$/)
  await expect(shown(page, 'No programs yet')).toBeVisible()
  await tab(page, 'Food').click()
  await expect(page).toHaveURL(/\/nutrition$/)
  await expect(shown(page, 'What did you eat today?')).toBeVisible()
  await openWeight(page)
  await expect(shown(page, 'What do you weigh today?')).toBeVisible()

  await tab(page, 'Home').click()
  await button(page, 'Settings').click()
  await page.locator('a[href="/settings/data"]').filter({ visible: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Export or put back' })).toBeVisible()
  await choose(page, exported)
  await button(page, 'Put it back').click()
  await expect(shown(page, 'Your export is back.')).toBeVisible()
  expect(await noHorizontalScroll(page)).toBe(true)

  // The last thing on the page has to scroll clear of the tab bar that floats over it.
  const done = button(page, 'Done')
  await main(page).hover()
  await page.mouse.wheel(0, 5000)
  const bar = await page.getByRole('navigation', { name: 'Primary' }).boundingBox()
  await expect.poll(async () => { const b = await done.boundingBox(); return b!.y + b!.height }).toBeLessThanOrEqual(bar!.y)
  await done.click()

  await openWeight(page)
  await expect(shown(page, /187/)).toBeVisible()
  await tab(page, 'Food').click()
  await expect(shown(page, FOOD)).toBeVisible()
  await tab(page, 'Train').click()
  await expect(shown(page, PROGRAM)).toBeVisible()
  await button(page, 'History').click()
  await expect(main(page).getByRole('link', { name: new RegExp(WORKOUT) }).filter({ visible: true }).first()).toBeVisible()
  expect(loads).toBe(0)
})

test('a refusal and a lost answer are never success, and sending again adds nothing twice', async ({ page, request }) => {
  await signInAs(page, await account(request, 'restore-lost'))
  await page.goto('/settings/data')
  await choose(page, '{"hello":"there"}')
  await button(page, 'Put it back').click()
  await expect(shown(page, /isn't a Lyftr export/)).toBeVisible()

  // The server writes everything; only its answer is lost.
  await page.route('**/api/v1/restore', async (route) => { await route.fetch(); await route.abort('connectionreset') }, { times: 1 })
  await choose(page, exported, 'Choose another file')
  await button(page, 'Put it back').click()
  await expect(shown(page, UNSURE)).toBeVisible()
  await expect(shown(page, 'Your export is back.')).toHaveCount(0)

  await button(page, 'Put it back').click()
  await expect(shown(page, 'Nothing was added.')).toBeVisible()
})
