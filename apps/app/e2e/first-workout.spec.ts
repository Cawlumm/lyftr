import { test, expect, type APIRequestContext, type Page } from '@playwright/test'
import { API_BASE as API } from './config'
import { blackholeUntilSignal } from './faults'
import { finishOnboarding, isHome, isOnboarding, registerFreshUser, signInAs, startNewLifter, submitRegister } from './onboardingHelpers'
import { recordCreatedUser } from './userRegistry'
import { sweepWidths } from './widths'

// The journey a new person makes on day one: sign up, answer, do the first workout, finish it, and
// find the next one on Home. onboarding.spec.ts holds the questions themselves; here they are only
// answered on the way. "No equipment" is the place picked, so the plan is floor moves, a held one
// among them.
//
// Nothing waits on an animation: every step waits for what the screen then says.
test.use({ storageState: { cookies: [], origins: [] } })
// These walk the list: a new account's workout shows one set at a time unless the list was picked.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lyftr_workout_layout', 'list'))
})

const SLOW = { timeout: 20_000 }
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true })
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const next = (page: Page) => page.getByTestId('home-next')
const WEEKDAY = /(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day/

type Saved = { exercises: { sets: { reps: number; duration?: number }[] }[] }
const list = async <T,>(request: APIRequestContext, token: string, path: string): Promise<T[]> =>
  (await (await request.get(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } })).json()).data ?? []

// From the first question to the running workout, for a new lifter with nothing but a floor.
async function answerAndStart(page: Page) {
  for (const [question, label] of [
    ['What do you want most?', /^Build muscle/], ['Have you lifted before?', /^New to it/],
    ['How many days a week?', /^3 days/], ['What can you train with?', /^Nothing/],
  ] as const) {
    await expect(title(page, question)).toBeVisible(SLOW)
    // A page that has just arrived ignores taps for a moment.
    await page.waitForTimeout(600)
    await page.getByRole('radio', { name: label }).click()
  }

  await expect(title(page, 'Your plan is ready')).toBeVisible(SLOW)
  const exercises = await page.getByTestId('plan-exercise').count()
  expect(exercises).toBeGreaterThanOrEqual(3)
  await page.waitForTimeout(600)
  await press(page, 'Start now')
  await expect.poll(() => new URL(page.url()).pathname, SLOW).toBe('/workouts/active')
  await expect(page.getByText(`Exercise 1 of ${exercises}`)).toBeVisible()
  return exercises
}

const toDo = (page: Page) => page.getByRole('button', { name: /^Complete set \d+, / })
const ticked = (page: Page) => page.getByRole('button', { name: /^Completed set \d+, / })

async function finish(page: Page) {
  await page.getByRole('button', { name: 'Finish', exact: true }).first().click()
  // Asked only with sets open.
  const open = page.getByRole('dialog', { name: /^Finish with \d+ sets? open\?$/ })
  const done = page.getByRole('button', { name: 'Done', exact: true })
  await expect(open.or(done).first()).toBeVisible()
  if (await open.isVisible()) await open.getByRole('button', { name: 'Finish', exact: true }).click()
}

test('signs up, answers, trains, finishes, and Home has the next workout', { tag: '@mobile' }, async ({ page, request }, testInfo) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await page.getByRole('link', { name: 'Get started' }).click()
  await page.getByLabel('Email', { exact: true }).filter({ visible: true }).fill(`e2e-first+${Date.now()}@lyftr.local`)
  await page.getByLabel('Password', { exact: true }).filter({ visible: true }).fill('password123')
  await page.getByLabel('Confirm password', { exact: true }).filter({ visible: true }).fill('password123')
  await submitRegister(page, () => press(page, 'Create account'))
  await expect.poll(() => isOnboarding(page.url()), SLOW).toBe(true)
  const token = (await page.evaluate(() => localStorage.getItem('access_token')))!
  recordCreatedUser(token)

  const exercises = await answerAndStart(page)
  const [program] = await list<{ days: { name: string }[] }>(request, token, '/programs')
  const [day, nextDay] = program.days.map((d) => d.name)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(day)

  // Help for a first workout: one exercise open with its how-to, the others a line each, and no
  // offer to pair two of them.
  await expect(page.getByRole('button', { name: /^How to do it, / })).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByTestId('exercise-queue-row')).toHaveCount(exercises - 1)
  await expect(page.getByRole('button', { name: /^Superset / })).toHaveCount(0)

  // Every set of every exercise, each taken from where the last one left the person.
  let sets = 0
  for (let i = 0; i < exercises; i++) {
    await expect(page.getByText(`Exercise ${i + 1} of ${exercises}`)).toBeVisible()
    const count = await toDo(page).count()
    expect(count).toBeGreaterThan(0)
    for (let n = 1; n <= count; n++) {
      await toDo(page).first().click()
      // A hold with no time is timed rather than saved empty: the first tick starts it, the next logs it.
      await page.waitForTimeout(200)
      if ((await page.getByRole('timer', { name: /^Time / }).count()) > 0) {
        await page.waitForTimeout(1000)
        await toDo(page).first().click()
      }
      // After an exercise's last set a phone's list goes on by itself, and its ticks fold away.
      if (n < count || i === exercises - 1) await expect(ticked(page)).toHaveCount(n)
    }
    sets += count
    // Wide, the plate stands beside the list and its button goes on; a phone's list goes on by itself.
    const on = page.getByTestId('gym-main-button')
    if (i < exercises - 1 && /^(Next|Start)/.test(await on.innerText())) {
      // Past the guard that takes two quick presses for one double tap (DOUBLE_MS, ExercisePage).
      await page.waitForTimeout(500)
      await on.click()
    }
  }
  await finish(page)

  await expect(title(page, 'First workout done!')).toBeVisible(SLOW)
  await expect(page.getByLabel(`${exercises} exercises`, { exact: true })).toBeVisible()
  await expect(page.getByLabel(`${sets} sets`, { exact: true })).toBeVisible()
  const upNext = page.getByTestId('finish-next')
  await expect(upNext).toContainText('Day 2')
  const when = (await upNext.innerText()).match(WEEKDAY)?.[0]
  expect(when, 'the finish screen names a day for the next workout').toBeTruthy()
  await expect(page.getByTestId('finish-queued')).toHaveCount(0)
  const size = page.viewportSize()!
  await sweepWidths(page, testInfo, 'first-finish', [320, 390, 768, 1280], { shoot: [390, 1280] })
  await page.setViewportSize(size)

  // Saved once, with the sets as they were done: reps for a rep move, seconds for a hold.
  const saved = await list<Saved>(request, token, '/workouts?limit=10')
  expect(saved).toHaveLength(1)
  const done = saved[0].exercises.flatMap((e) => e.sets)
  expect(done).toHaveLength(sets)
  expect(done.every((s) => s.reps > 0 || (s.duration ?? 0) > 0)).toBe(true)

  await press(page, 'Done')
  await expect.poll(() => isHome(page.url())).toBe(true)
  // Trained today, so Home says so and names what comes; the day is on the rack.
  const homeSaysNext = async () => {
    await expect(next(page).getByRole('heading', { name: 'Done for today' })).toBeVisible(SLOW)
    await expect(next(page)).toContainText(`${nextDay} is next`)
    await expect(next(page).getByRole('button', { name: 'Train anyway' })).toBeVisible()
    await expect(next(page).getByLabel(/^Today, trained/)).toBeVisible()
  }
  await homeSaysNext()
  // The finish opened over the workout; the tab behind it is back on its list, not on the workout left.
  await page.getByRole('navigation', { name: 'Primary' }).getByText('Train', { exact: true }).click()
  await expect.poll(() => new URL(page.url()).pathname).toBe('/workouts')
  await expect(page.getByRole('main').getByRole('link', { name: new RegExp(day) })).toBeVisible()
  // From the server too, not only from what the phone remembered.
  await page.goto('/')
  await homeSaysNext()
  expect(await list(request, token, '/programs')).toHaveLength(1)
})

test('the first finish with no answer from the server says the same, and uploads once', { tag: '@mobile' }, async ({ page, request }) => {
  test.setTimeout(90_000)
  const user = await registerFreshUser(request, 'first')
  await signInAs(page, user)
  await page.goto('/')
  const exercises = await answerAndStart(page)
  const [program] = await list<{ days: { name: string }[] }>(request, user.token, '/programs')
  const nextDay = program.days[1].name

  await toDo(page).first().click()
  await expect(ticked(page)).toHaveCount(1)
  const signal = await blackholeUntilSignal(page, '**/api/v1/**')
  await finish(page)

  // One set of many is still a first workout, told as the start it is.
  await expect(title(page, 'You made a start')).toBeVisible(SLOW)
  await expect(page.getByLabel('1 exercise', { exact: true })).toBeVisible()
  await expect(page.getByLabel('1 set', { exact: true })).toBeVisible()
  expect(exercises).toBeGreaterThan(1)
  await expect(page.getByTestId('finish-next')).toContainText('Day 2')
  await expect(page.getByTestId('finish-queued')).toContainText('Saved on this phone')
  expect(await list(request, user.token, '/workouts?limit=10')).toHaveLength(0)

  await press(page, 'Done')
  await expect.poll(() => isHome(page.url())).toBe(true)

  // The signal is back; the next app start uploads it by itself, once.
  signal()
  await page.reload()
  await expect.poll(async () => (await list(request, user.token, '/workouts?limit=10')).length, SLOW).toBe(1)
  await expect(next(page)).toContainText(`${nextDay} is next`, SLOW)
  await expect(next(page).getByLabel(/^Today, trained/)).toBeVisible()
  await page.reload()
  await expect(next(page)).toContainText(`${nextDay} is next`, SLOW)
  expect(await list(request, user.token, '/workouts?limit=10')).toHaveLength(1)
})

// Someone who left onboarding without a plan: Home offers to build one, and nothing about food or
// body weight that they never asked for.
test('Home builds the plan that onboarding did not', async ({ page, request }) => {
  const user = await registerFreshUser(request, 'noplan')
  await finishOnboarding(request, user.token)
  await signInAs(page, user)
  await page.goto('/')
  await expect(next(page).getByRole('heading', { name: 'Get a plan made for you' })).toBeVisible(SLOW)
  await expect(page.getByText('kcal', { exact: false })).toHaveCount(0)
  await expect(page.getByTestId('home-track')).toHaveText(['Track food', 'Track body weight'])

  await press(page, 'Build my plan')
  await expect(next(page)).toContainText('Day 1 is ready when you are', SLOW)
  const programs = await list<{ days: { name: string }[] }>(request, user.token, '/programs')
  expect(programs).toHaveLength(1)
  await page.getByRole('button', { name: 'Start day 1', exact: true }).click()
  await expect.poll(() => new URL(page.url()).pathname).toBe('/workouts/active')
})

// One set at a time, as a new account gets it: look at the exercise, then the set with one hint.
test('the first exercise is looked at before the clock starts', { tag: '@mobile' }, async ({ page, request }) => {
  const user = await registerFreshUser(request, 'look')
  await startNewLifter(request, user.token)
  await signInAs(page, user)
  await page.addInitScript(() => localStorage.setItem('lyftr_workout_layout', 'gym'))
  await page.goto('/')
  await press(page, 'Start day 1')
  await expect(page.getByTestId('look-count')).toContainText('Exercise 1 of', SLOW)
  await expect(page.getByRole('timer')).toHaveCount(0)
  await press(page, "I'm set up")
  await expect(page.getByTestId('gym-first-set')).toBeVisible()
  await expect(page.getByTestId('look-first')).toHaveCount(0)
})
