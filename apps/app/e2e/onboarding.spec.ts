import { test, expect, type Page } from '@playwright/test'
import { recordCreatedUser } from './userRegistry'
import { isHome, isOnboarding, registerFreshUser, signInAs } from './onboardingHelpers'

// The gate and the flow behind it. A brand-new account is sent to /onboarding until
// settings.onboarded_at is set; every other spec finishes it through onboardingHelpers, so this
// is the one place the screens themselves are walked. Strings are en.json's onboarding.*.
//
// The goal is the only required question: its call to action is disabled until one is picked,
// and its label names the pick. Training and equipment are skippable; the plan's one action
// is "Go to Today".
test.use({ storageState: { cookies: [], origins: [] } })

const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name })
const radio = (page: Page, label: RegExp) => page.getByRole('radio', { name: label })

test('a new account registers into onboarding, answers, and lands on Home for good', { tag: '@mobile' }, async ({ page }) => {
  await page.goto('/register')
  await page.getByLabel('Email', { exact: true }).filter({ visible: true }).fill(`e2e-onb+${Date.now()}@lyftr.local`)
  await page.getByLabel('Password', { exact: true }).filter({ visible: true }).fill('password123')
  await page.getByLabel('Confirm password', { exact: true }).filter({ visible: true }).fill('password123')
  await page.getByRole('button', { name: /create account/i }).click()

  await page.waitForURL(isOnboarding)
  const token = await page.evaluate(() => localStorage.getItem('access_token'))
  if (token) recordCreatedUser(token)

  // Goal: nothing is preselected, so there is nothing to continue with yet.
  await expect(title(page, "What's your main goal?")).toBeVisible()
  await expect(page.getByRole('progressbar', { name: 'Step 1 of 4' })).toBeVisible()
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Choose a goal' })).toBeDisabled()

  // Picking a goal names the action after it and enables it.
  await radio(page, /^Build muscle/).click()
  await expect(radio(page, /^Build muscle/)).toBeChecked()
  await expect(page.getByRole('button', { name: 'Choose a goal' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Build my muscle plan' }).click()

  // Training and equipment can be left unanswered.
  await expect(title(page, 'How do you train?')).toBeVisible()
  await expect(page.getByRole('progressbar', { name: 'Step 2 of 4' })).toBeVisible()
  await page.getByRole('button', { name: 'Skip', exact: true }).click()
  await expect(title(page, 'What do you have access to?')).toBeVisible()
  await page.getByRole('button', { name: 'Skip', exact: true }).click()

  await expect(title(page, 'Your plan is ready')).toBeVisible()
  await page.getByRole('button', { name: 'Go to Today' }).click()

  await page.waitForURL(isHome)
  await expect(page.getByRole('navigation')).toBeVisible()

  // Done is saved on the account, not in the tab: a reload does not send it back.
  await page.reload()
  await expect(page.getByRole('navigation')).toBeVisible()
  expect(isHome(page.url())).toBe(true)
  await page.goto('/onboarding')
  await page.waitForURL(isHome)
})

test.describe('with an account that has not onboarded', () => {
  let user: Awaited<ReturnType<typeof registerFreshUser>>

  test.beforeEach(async ({ page, request }) => {
    user = await registerFreshUser(request)
    await signInAs(page, user)
  })

  test('any app address opens onboarding, and Back returns to the answer', async ({ page }) => {
    await page.goto('/workouts')
    await page.waitForURL(isOnboarding)
    await expect(title(page, "What's your main goal?")).toBeVisible()
    // Nothing before the first step to go back to.
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toHaveCount(0)

    await radio(page, /^Get stronger/).click()
    await page.getByRole('button', { name: 'Build my strength plan' }).click()
    await expect(title(page, 'How do you train?')).toBeVisible()

    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await expect(title(page, "What's your main goal?")).toBeVisible()
    await expect(radio(page, /^Get stronger/)).toBeChecked()
    expect(isOnboarding(page.url())).toBe(true)
  })

  test('refreshing on /onboarding stays on /onboarding', async ({ page }) => {
    await page.goto('/onboarding')
    await expect(title(page, "What's your main goal?")).toBeVisible()
    await page.reload()
    await expect(title(page, "What's your main goal?")).toBeVisible()
    expect(isOnboarding(page.url())).toBe(true)
  })
})
