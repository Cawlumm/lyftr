import { test, expect, type Page } from '@playwright/test'
import { API_BASE } from './config'
import { recordCreatedUser } from './userRegistry'
import { isHome, isOnboarding, registerFreshUser, signInAs, submitRegister } from './onboardingHelpers'

// The gate and the flow behind it. A brand-new account is sent to /onboarding until
// settings.onboarded_at is set; every other spec finishes it through onboardingHelpers, so this
// is the one place the screens themselves are walked. Strings are en.json's onboarding.*.
//
// Five steps: goal, days and experience, place, building, the first workout. The goal and the place
// have to be picked or skipped. Building is not a question: it asks the server for a starter plan and
// moves on by itself, so assertions wait on headings, never on its captions. The e2e stack's catalog
// is the oedb stub: a few dozen exercises, enough for a plan from any answer, floor moves included, so a
// failed build is made by answering the request here.
test.use({ storageState: { cookies: [], origins: [] } })
// These walk the list: a new account's workout shows one set at a time unless the list was picked.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lyftr_workout_layout', 'list'))
})

const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name })
const radio = (page: Page, label: RegExp) => page.getByRole('radio', { name: label })
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const progress = (page: Page, n: number) => page.getByRole('progressbar', { name: `Step ${n} of 5` })
const SLOW = { timeout: 20_000 }

const GOAL = "What's your main goal?"
const DAYS = 'How many days a week?'
const PLACE = 'Where do you train?'

async function pickGoal(page: Page) {
  await radio(page, /^Build muscle/).click()
  await press(page, 'Continue')
  await expect(title(page, DAYS)).toBeVisible()
}

async function toPlace(page: Page) {
  await pickGoal(page)
  await radio(page, /^3 days$/).click()
  await radio(page, /^New to lifting/).click()
  await press(page, 'Continue')
  await expect(title(page, PLACE)).toBeVisible()
}

// The list behind "Let me choose", with two picked.
async function chooseEquipment(page: Page) {
  await radio(page, /^Let me choose/).click()
  await press(page, 'Choose equipment')
  await expect(title(page, 'What can you use?')).toBeVisible()
  await expect(page.getByRole('checkbox')).toHaveCount(10)
  await expect(page.getByRole('button', { name: 'Choose at least one' })).toBeDisabled()
  for (const name of ['Barbell', 'Dumbbell']) await page.getByRole('checkbox', { name, exact: true }).click()
}

async function expectFirstWorkout(page: Page) {
  await expect(title(page, 'Your first workout')).toBeVisible(SLOW)
  await expect(progress(page, 5)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toHaveCount(0)
  await expect(page.getByTestId('plan-day')).toHaveCount(1)
  expect(await page.getByTestId('plan-exercise').count()).toBeGreaterThan(0)
}

test('a new account registers into onboarding, answers, and lands on Home for good', { tag: '@mobile' }, async ({ page }) => {
  await page.goto('/register')
  await page.getByLabel('Email', { exact: true }).filter({ visible: true }).fill(`e2e-onb+${Date.now()}@lyftr.local`)
  await page.getByLabel('Password', { exact: true }).filter({ visible: true }).fill('password123')
  await page.getByLabel('Confirm password', { exact: true }).filter({ visible: true }).fill('password123')
  await submitRegister(page, () => page.getByRole('button', { name: /create account/i }).click())

  await expect(title(page, GOAL)).toBeVisible(SLOW)
  expect(isOnboarding(page.url())).toBe(true)
  const token = await page.evaluate(() => localStorage.getItem('access_token'))
  if (token) recordCreatedUser(token)

  // Nothing is preselected, so there is nothing to continue with yet.
  await expect(progress(page, 1)).toBeVisible()
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Choose a goal' })).toBeDisabled()
  await radio(page, /^Build muscle/).click()
  await expect(radio(page, /^Build muscle/)).toBeChecked()
  await press(page, 'Continue')

  await expect(title(page, DAYS)).toBeVisible()
  await expect(progress(page, 2)).toBeVisible()
  await radio(page, /^3 days$/).click()
  await radio(page, /^New to lifting/).click()
  await press(page, 'Continue')

  await expect(title(page, PLACE)).toBeVisible()
  await expect(progress(page, 3)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Choose a place' })).toBeDisabled()
  await chooseEquipment(page)
  await press(page, 'Build my plan')

  await expectFirstWorkout(page)
  await press(page, 'Not now')
  await expect.poll(() => isHome(page.url())).toBe(true)
  await expect(page.getByRole('navigation')).toBeVisible()

  // Done is saved on the account, not in the tab: a reload does not send it back.
  await page.reload()
  await expect(page.getByRole('navigation')).toBeVisible()
  expect(isHome(page.url())).toBe(true)
  await page.goto('/onboarding')
  await expect.poll(() => isHome(page.url())).toBe(true)
})

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('the plan still builds, and Start opens its first workout', async ({ page, request }) => {
    const user = await registerFreshUser(request, 'onb-rm')
    await signInAs(page, user)
    await page.goto('/onboarding')
    await toPlace(page)
    await chooseEquipment(page)
    await press(page, 'Build my plan')
    await expectFirstWorkout(page)
    await press(page, 'Start workout')
    await expect.poll(() => new URL(page.url()).pathname, SLOW).toBe('/workouts/active')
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
    await expect(title(page, GOAL)).toBeVisible(SLOW)
    expect(isOnboarding(page.url())).toBe(true)
    // Nothing before the first step to go back to.
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toHaveCount(0)

    await radio(page, /^Get stronger/).click()
    await press(page, 'Continue')
    await expect(title(page, DAYS)).toBeVisible()
    await press(page, 'Back')
    await expect(title(page, GOAL)).toBeVisible()
    await expect(radio(page, /^Get stronger/)).toBeChecked()
    expect(isOnboarding(page.url())).toBe(true)
  })

  // A common way through, and the answers it leaves are the ones with the least to build from.
  test('skipping every question still ends on a first workout', async ({ page, request }) => {
    await page.goto('/onboarding')
    for (const step of [GOAL, DAYS, PLACE]) {
      await expect(title(page, step)).toBeVisible(SLOW)
      await press(page, 'Skip')
    }
    await expectFirstWorkout(page)
    await expect(page.getByText('Made for a new lifter with no equipment.', { exact: false })).toBeVisible()

    // Reloading here keeps the plan and never asks for a second one.
    const first = await page.getByTestId('plan-exercise').first().getAttribute('aria-label')
    await page.reload()
    await expectFirstWorkout(page)
    await expect(page.getByTestId('plan-exercise').first()).toHaveAttribute('aria-label', first!)
    const headers = { Authorization: `Bearer ${user.token}` }
    expect((await (await request.get(`${API_BASE}/programs`, { headers })).json()).data).toHaveLength(1)

    // The unit follows the browser's region until it is changed here.
    await expect(page.getByText('Weights in lb', { exact: true })).toBeVisible()
    await press(page, 'Change weights to kg')
    await expect(page.getByText('Weights in kg', { exact: true })).toBeVisible()
    await press(page, 'Not now')
    await expect.poll(() => isHome(page.url()), SLOW).toBe(true)
    // Sent behind the screen, so the account has it a moment later.
    await expect.poll(async () => (await (await request.get(`${API_BASE}/settings`, { headers })).json()).data.weight_unit).toBe('kg')
  })

  test('a plan that cannot be built keeps the answers, and nobody is stuck', async ({ page }) => {
    await page.route(/\/programs\/starter/, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 422, json: { error: 'no plan fits', code: 'STARTER_UNAVAILABLE' } })
        : route.continue(),
    )
    await page.goto('/onboarding')
    await toPlace(page)
    await radio(page, /^Full gym/).click()
    await press(page, 'Build my plan')

    await expect(title(page, 'No plan yet')).toBeVisible(SLOW)
    await expect(page.getByRole('alert').filter({ visible: true })).toBeVisible()
    for (const said of ['Build muscle', '3 days', 'Full gym']) await expect(page.getByText(said, { exact: true })).toBeVisible()

    // Trying again fails the same way and does not trap anyone.
    await press(page, 'Try again')
    await expect(title(page, 'No plan yet')).toBeVisible(SLOW)
    await press(page, 'Change my answers')
    await expect(radio(page, /^Full gym/)).toBeChecked()
    await press(page, 'Build my plan')
    await expect(title(page, 'No plan yet')).toBeVisible(SLOW)

    await press(page, 'Continue without a plan')
    await expect.poll(() => isHome(page.url()), SLOW).toBe(true)
    await expect(page.getByRole('navigation')).toBeVisible()
  })

  // Pictures that lost a race with their own preload stayed grey for good after a reload.
  test('refreshing on /onboarding stays there, with every picture drawn', async ({ page }) => {
    await page.goto('/onboarding')
    await expect(title(page, GOAL)).toBeVisible(SLOW)
    for (let i = 0; i < 3; i++) {
      await page.reload()
      await expect(title(page, GOAL)).toBeVisible(SLOW)
      const faint = () => page.getByTestId('option-object-image').evaluateAll((all) => all.filter((el) => {
        let opacity = 1
        for (let n: Element | null = el; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity)
        return opacity < 0.9
      }).length)
      await expect(page.getByTestId('option-object-image')).toHaveCount(4)
      await expect.poll(faint).toBe(0)
    }
    expect(isOnboarding(page.url())).toBe(true)
  })
})
