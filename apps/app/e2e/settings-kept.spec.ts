import { test, expect, type APIRequestContext, type Page } from '@playwright/test'
import { API_BASE } from './config'
import { blackholeUntilSignal } from './faults'
import { finishOnboarding, isHome, registerFreshUser, signInAs, type FreshUser } from './onboardingHelpers'

// The settings kept on the phone (#379): a kg lifter on a dead network is never given a "lb" box
// that would store 100 as 100 lb, and finishing onboarding waits for no server.
test.use({ storageState: { cookies: [], origins: [] } })

const SLOW = { timeout: 20_000 }
const KG_100_IN_LB = 220.462
const auth = (u: FreshUser) => ({ Authorization: `Bearer ${u.token}` })
const settings = async (request: APIRequestContext, u: FreshUser) =>
  (await (await request.get(`${API_BASE}/settings`, { headers: auth(u) })).json()).data
const weights = async (request: APIRequestContext, u: FreshUser): Promise<{ weight: number }[]> =>
  (await (await request.get(`${API_BASE}/weight`, { headers: auth(u) })).json()).data ?? []

async function kgLifter(request: APIRequestContext, page: Page): Promise<FreshUser> {
  const user = await registerFreshUser(request, 'kg')
  await finishOnboarding(request, user.token)
  const res = await request.put(`${API_BASE}/settings`, { headers: auth(user), data: { weight_unit: 'kg' } })
  expect(res.ok()).toBe(true)
  await signInAs(page, user)
  return user
}

async function logHundred(page: Page) {
  // A new account has no weigh-in: the page's button opens the sheet on its keys.
  await page.getByRole('button', { name: 'Enter my weight' }).filter({ visible: true }).click()
  await page.getByRole('textbox', { name: /^weight/ }).fill('100')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
}

test('a new phone that cannot read the settings asks for the unit, and 100 is 100 kg', { tag: '@mobile' }, async ({ page, request }) => {
  const user = await kgLifter(request, page)
  await blackholeUntilSignal(page, '**/api/v1/settings')
  await page.goto('/weight')
  await expect(page.getByText('Do you lift in kg or lb?')).toBeVisible(SLOW)
  await page.getByRole('button', { name: 'kg', exact: true }).click()
  await logHundred(page)
  await expect.poll(async () => (await weights(request, user)).length, SLOW).toBe(1)
  expect((await weights(request, user))[0].weight).toBeCloseTo(KG_100_IN_LB, 2)
})

test('a phone that has read them once opens in kg at once, asking nothing', async ({ page, request }) => {
  const user = await kgLifter(request, page)
  await page.goto('/weight')
  await expect(page.getByRole('button', { name: 'Enter my weight' })).toBeVisible(SLOW)
  await blackholeUntilSignal(page, '**/api/v1/settings')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Enter my weight' })).toBeVisible(SLOW)
  await expect(page.getByText('Do you lift in kg or lb?')).toHaveCount(0)
  await logHundred(page)
  await expect.poll(async () => (await weights(request, user)).length, SLOW).toBe(1)
  expect((await weights(request, user))[0].weight).toBeCloseTo(KG_100_IN_LB, 2)
})

test('Start at the end of onboarding waits for no save, and the answers arrive with the signal', async ({ page, request }) => {
  test.setTimeout(90_000)
  const user = await registerFreshUser(request, 'start')
  await signInAs(page, user)
  await page.goto('/onboarding')
  await expect(page.getByRole('heading', { level: 1, name: 'What do you want most?' })).toBeVisible(SLOW)
  let silent = true
  await page.route('**/api/v1/settings', (r) => (silent && r.request().method() === 'PUT' ? undefined : r.fallback()))
  // A page that has just arrived ignores taps for a moment.
  await page.waitForTimeout(600)
  await page.getByRole('radio', { name: /^Get stronger/ }).click()
  for (const step of ['Have you lifted before?', 'How many days a week?', 'What can you train with?']) {
    await expect(page.getByRole('heading', { level: 1, name: step })).toBeVisible(SLOW)
    await page.waitForTimeout(600)
    await page.getByRole('button', { name: 'Skip', exact: true }).click()
  }
  await expect(page.getByRole('heading', { level: 1, name: 'Your plan is ready' })).toBeVisible(SLOW)
  await page.waitForTimeout(600)
  await page.getByRole('button', { name: 'Start now', exact: true }).click()
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 5_000 }).toBe('/workouts/active')
  expect((await settings(request, user)).onboarded_at).toBeNull()

  await page.reload()
  await expect.poll(() => new URL(page.url()).pathname, SLOW).toBe('/workouts/active')
  await page.goto('/')
  await expect.poll(() => isHome(page.url()), SLOW).toBe(true)

  silent = false
  await page.reload()
  await expect.poll(async () => (await settings(request, user)).onboarded_at, SLOW).not.toBeNull()
  expect((await settings(request, user)).goal).toBe('get_stronger')
})
