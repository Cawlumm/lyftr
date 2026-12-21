import { test, expect, type Page } from '@playwright/test'
import { recordCreatedUser } from './userRegistry'
import { isHome, isOnboarding, registerFreshUser, signInAs } from './onboardingHelpers'

// The gate and the flow behind it. A brand-new account is sent to /onboarding until
// settings.onboarded_at is set; every other spec finishes it through onboardingHelpers, so this
// is the one place the screens themselves are walked. Strings are en.json's onboarding.*.
//
// Six steps: goal, training, equipment, units, building, plan. The goal is the only required
// question. Building is not a question: it asks the server for a starter plan and moves on by
// itself (its plates animation holds it for about 2.4 s even on an instant server, and its caption
// changes with the beats, so assertions wait on the step's heading and the Plan heading, never on
// caption text). The e2e
// stack's catalog is the oedb stub: only barbell or barbell + dumbbell builds a plan (3 days);
// any other equipment answers 422 STARTER_UNAVAILABLE.
test.use({ storageState: { cookies: [], origins: [] } })

const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name })
const radio = (page: Page, label: RegExp) => page.getByRole('radio', { name: label })
const progress = (page: Page, n: number) => page.getByRole('progressbar', { name: `Step ${n} of 6` })
const SLOW = { timeout: 20_000 }

async function pickGoal(page: Page) {
  await radio(page, /^Build muscle/).click()
  await page.getByRole('button', { name: 'Build my muscle plan' }).click()
  await expect(title(page, 'How do you train?')).toBeVisible()
}

// From training to the units step with the given equipment picked.
async function toUnits(page: Page, equipment: string[]) {
  await radio(page, /^3 days$/).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(title(page, 'What do you have access to?')).toBeVisible()
  for (const name of equipment) await page.getByRole('checkbox', { name, exact: true }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(title(page, 'Which units do you use?')).toBeVisible()
  await expect(progress(page, 4)).toBeVisible()
}

// From the units step's Continue: building moves on by itself once the server has built the plan
// and the animation has played; no Back, no Skip. Ends on the Plan step with the starter program.
async function expectBuiltPlan(page: Page) {
  await expect(title(page, 'Building your plan')).toBeVisible(SLOW)
  await expect(progress(page, 5)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toHaveCount(0)

  await expect(title(page, 'Your plan is ready')).toBeVisible(SLOW)
  await expect(progress(page, 6)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Starter plan' })).toBeVisible()
  await expect(page.getByTestId('plan-day')).toHaveCount(3)
}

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
  await expect(progress(page, 1)).toBeVisible()
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Choose a goal' })).toBeDisabled()

  // Picking a goal names the action after it and enables it.
  await radio(page, /^Build muscle/).click()
  await expect(radio(page, /^Build muscle/)).toBeChecked()
  await expect(page.getByRole('button', { name: 'Choose a goal' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Build my muscle plan' }).click()

  await expect(title(page, 'How do you train?')).toBeVisible()
  await expect(progress(page, 2)).toBeVisible()
  await radio(page, /^3 days$/).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()

  await expect(title(page, 'What do you have access to?')).toBeVisible()
  await expect(progress(page, 3)).toBeVisible()
  await page.getByRole('checkbox', { name: 'Barbell', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Dumbbell', exact: true }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()

  // Units: one is always shown picked (the device default); choose kilograms.
  await expect(title(page, 'Which units do you use?')).toBeVisible()
  await expect(progress(page, 4)).toBeVisible()
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(1)
  await radio(page, /^Kilograms/).click()
  await expect(radio(page, /^Kilograms/)).toBeChecked()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()

  await expectBuiltPlan(page)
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

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('the plan still builds and the flow reaches Home', async ({ page, request }) => {
    const user = await registerFreshUser(request, 'onb-rm')
    await signInAs(page, user)
    await page.goto('/onboarding')
    await pickGoal(page)
    await toUnits(page, ['Barbell', 'Dumbbell'])
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expectBuiltPlan(page)
    await page.getByRole('button', { name: 'Go to Today' }).click()
    await page.waitForURL(isHome)
    await expect(page.getByRole('navigation')).toBeVisible()
  })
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

  test('units carry on with the default, and Skip leaves the step', async ({ page }) => {
    await page.goto('/onboarding')
    await pickGoal(page)
    await page.getByRole('button', { name: 'Skip', exact: true }).click()
    await expect(title(page, 'What do you have access to?')).toBeVisible()
    await page.getByRole('button', { name: 'Skip', exact: true }).click()
    await expect(title(page, 'Which units do you use?')).toBeVisible()
    await expect(progress(page, 4)).toBeVisible()
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible()
  })

  test('a plan that cannot be built says so, and Skip carries on without a program', async ({ page }) => {
    await page.goto('/onboarding')
    await pickGoal(page)
    await toUnits(page, ['Cable'])
    await page.getByRole('button', { name: 'Continue', exact: true }).click()

    // The stub catalog has no cable plan: 422 STARTER_UNAVAILABLE, shown on the building step.
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible(SLOW)
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(title(page, 'Building your plan')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Skip', exact: true })).toHaveCount(0)

    // Trying again fails the same way and does not trap anyone.
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible(SLOW)

    await page.getByRole('button', { name: "Skip. I'll build my own later" }).click()
    await expect(title(page, 'Your plan is ready')).toBeVisible()
    await expect(progress(page, 6)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toHaveCount(0)
    await expect(page.getByTestId('plan-day')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Starter plan' })).toHaveCount(0)
    // With no program the plan reads the answers back.
    await expect(page.getByLabel('Equipment: Cable')).toBeVisible()

    await page.getByRole('button', { name: 'Go to Today' }).click()
    await page.waitForURL(isHome)
    await expect(page.getByRole('navigation')).toBeVisible()
  })

  test('refreshing on /onboarding stays on /onboarding', async ({ page }) => {
    await page.goto('/onboarding')
    await expect(title(page, "What's your main goal?")).toBeVisible()
    await page.reload()
    await expect(title(page, "What's your main goal?")).toBeVisible()
    expect(isOnboarding(page.url())).toBe(true)
  })
})
