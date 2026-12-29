import { test, expect, type Page } from '@playwright/test'
import { API_BASE } from './config'
import { recordCreatedUser } from './userRegistry'
import { isHome, isOnboarding, registerFreshUser, signInAs, submitRegister } from './onboardingHelpers'

// The gate and the flow behind it. A brand-new account is sent to /onboarding until
// settings.onboarded_at is set; every other spec finishes it through onboardingHelpers, so this
// is the one place the screens themselves are walked. Strings are en.json's onboarding.*.
//
// Four questions, a page each: goal, experience, days, equipment. A tap on an answer moves on. Then
// building, and the plan. Building is not a question: it asks the server for a starter plan and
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
const progress = (page: Page, n: number) => page.getByRole('progressbar', { name: `Step ${n} of 4` })
// A page that has just arrived ignores taps for a moment, so a double tap answers one question.
const ARRIVE = 600
const SLOW = { timeout: 20_000 }

const GOAL = 'What do you want most?'
const LIFTED = 'Have you lifted before?'
const DAYS = 'How many days a week?'
const PLACE = 'What can you train with?'
const PLAN = 'Your plan is ready'

async function answer(page: Page, question: string, label: RegExp) {
  await expect(title(page, question)).toBeVisible(SLOW)
  await page.waitForTimeout(ARRIVE)
  await radio(page, label).click()
}

async function toPlace(page: Page) {
  await answer(page, GOAL, /^Build muscle/)
  await answer(page, LIFTED, /^New to it/)
  await answer(page, DAYS, /^3 days/)
  await expect(title(page, PLACE)).toBeVisible()
}

// The list behind "Let me choose", with two picked.
async function chooseEquipment(page: Page) {
  await answer(page, PLACE, /^Let me choose/)
  await expect(title(page, 'What can you use?')).toBeVisible()
  await expect(page.getByRole('checkbox')).toHaveCount(10)
  await expect(page.getByRole('button', { name: 'Choose at least one' })).toBeDisabled()
  await page.waitForTimeout(ARRIVE)
  for (const name of ['Barbell', 'Dumbbell']) await page.getByRole('checkbox', { name, exact: true }).click()
}

async function expectFirstWorkout(page: Page) {
  await expect(title(page, PLAN)).toBeVisible(SLOW)
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toHaveCount(0)
  await expect(page.getByTestId('plan-day')).toHaveCount(1)
  expect(await page.getByTestId('plan-exercise').count()).toBeGreaterThan(0)
  await page.waitForTimeout(ARRIVE)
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

  // Nothing is preselected.
  await expect(progress(page, 1)).toBeVisible()
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0)
  await answer(page, GOAL, /^Build muscle/)
  await expect(progress(page, 2)).toBeVisible()
  await answer(page, LIFTED, /^New to it/)
  await expect(progress(page, 3)).toBeVisible()
  await answer(page, DAYS, /^3 days/)
  await expect(progress(page, 4)).toBeVisible()
  await chooseEquipment(page)
  await press(page, 'Build my plan')

  await expectFirstWorkout(page)
  await press(page, 'Save it for later')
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
    await press(page, 'Start now')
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

    await answer(page, GOAL, /^Get stronger/)
    await expect(title(page, LIFTED)).toBeVisible()
    await press(page, 'Back')
    await expect(title(page, GOAL)).toBeVisible()
    await expect(radio(page, /^Get stronger/)).toBeChecked()
    expect(isOnboarding(page.url())).toBe(true)
  })

  // A common way through, and the answers it leaves are the ones with the least to build from.
  test('skipping every question still ends on a first workout', async ({ page, request }) => {
    await page.goto('/onboarding')
    for (const step of [GOAL, LIFTED, DAYS, PLACE]) {
      await expect(title(page, step)).toBeVisible(SLOW)
      await page.waitForTimeout(ARRIVE)
      await press(page, 'Skip')
    }
    await expectFirstWorkout(page)
    for (const said of ['New to lifting', 'No equipment']) await expect(page.getByRole('button', { name: `${said}. Change this answer` })).toBeVisible()

    // Reloading here keeps the plan and never asks for a second one.
    const first = await page.getByTestId('plan-exercise').first().getAttribute('aria-label')
    await page.reload()
    await expectFirstWorkout(page)
    await expect(page.getByTestId('plan-exercise').first()).toHaveAttribute('aria-label', first!)
    const headers = { Authorization: `Bearer ${user.token}` }
    expect((await (await request.get(`${API_BASE}/programs`, { headers })).json()).data).toHaveLength(1)

    // An answer changed here makes the plan anew, in place of the one there was.
    await press(page, 'No equipment. Change this answer')
    await answer(page, PLACE, /^Dumbbells/)
    await expectFirstWorkout(page)
    await expect(page.getByRole('button', { name: 'Dumbbells. Change this answer' })).toBeVisible()
    expect((await (await request.get(`${API_BASE}/programs`, { headers })).json()).data).toHaveLength(1)

    await press(page, 'Save it for later')
    await expect.poll(() => isHome(page.url()), SLOW).toBe(true)
    await expect(page.getByTestId('home-next').getByRole('heading', { name: 'Day 1 is ready when you are' })).toBeVisible(SLOW)
  })

  test('"I have my own plan" opens one empty plan, and Train leads to it', async ({ page, request }) => {
    await page.goto('/onboarding')
    await expect(title(page, GOAL)).toBeVisible(SLOW)
    await page.waitForTimeout(ARRIVE)
    await press(page, 'I have my own plan')
    await expect.poll(() => new URL(page.url()).pathname, SLOW).toMatch(/^\/programs\/\d+$/)

    const headers = { Authorization: `Bearer ${user.token}` }
    const programs = (await (await request.get(`${API_BASE}/programs`, { headers })).json()).data
    expect(programs).toHaveLength(1)
    expect(new URL(page.url()).pathname).toBe(`/programs/${programs[0].id}`)

    // Done is saved: the app opens on Home and never asks again.
    await page.goto('/')
    await expect(page.getByRole('navigation')).toBeVisible(SLOW)
    expect(isHome(page.url())).toBe(true)
    await page.getByRole('navigation').getByRole('link', { name: 'Train' }).click()
    await expect.poll(() => new URL(page.url()).pathname, SLOW).toBe('/programs')
    expect((await (await request.get(`${API_BASE}/programs`, { headers })).json()).data).toHaveLength(1)
  })

  test('a plan that cannot be built keeps the answers, and nobody is stuck', async ({ page }) => {
    await page.route(/\/programs\/starter/, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 422, json: { error: 'no plan fits', code: 'STARTER_UNAVAILABLE' } })
        : route.continue(),
    )
    await page.goto('/onboarding')
    await toPlace(page)
    await answer(page, PLACE, /^A full gym/)

    await expect(title(page, 'No plan yet')).toBeVisible(SLOW)
    await expect(page.getByRole('alert').filter({ visible: true })).toBeVisible()
    for (const said of ['Build muscle', '3 days', 'Full gym']) await expect(page.getByText(said, { exact: true })).toBeVisible()

    // Trying again fails the same way and does not trap anyone.
    await press(page, 'Try again')
    await expect(title(page, 'No plan yet')).toBeVisible(SLOW)
    await press(page, 'Change my answers')
    await expect(radio(page, /^A full gym/)).toBeChecked()
    await answer(page, PLACE, /^A full gym/)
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
