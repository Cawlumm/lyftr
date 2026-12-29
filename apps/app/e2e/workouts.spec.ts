import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { swipeExercise } from './swipe'
import { API_BASE as API } from './config'
import { cleanupSeed } from './seedHelpers'

// Ports web/e2e/workouts.spec.ts one test to one test. Differences from the Vite app:
//  - the active workout lives at /workouts/active; one added test pins that the old
//    /workout/active URL still lands there (C09);
//  - queries are by role and accessible name instead of `.card` and `input[placeholder=..]`:
//    workout cards are links whose Edit and Delete buttons appear on hover or focus at this
//    project's desktop width, and the set inputs are labelled "Set reps" and "Set weight";
//  - the gym overlay is a modal dialog named "Workout" (C30), so every gym query is scoped to
//    it instead of taking nth(1) of the page's inputs, and the focus test asserts that Tab
//    never leaves the dialog rather than looking for an inert `main`;
//  - the two list tests that only asserted `if` a volume existed now seed a logged set, so
//    they can fail.
const E2E_WORKOUT_NAME = 'Test Workout E2E'
const SEED_WORKOUT_NAME = 'Seeded Test Workout'
const SEED_SEARCH_WORKOUT_NAME = 'ZZZ E2E SearchTarget Workout'
const PROG_PROGRESSION_NAME = 'E2E AutoProgression Routine'
const LAYOUT_KEY = 'lyftr_workout_layout'
const SESSION_KEY = 'lyftr_active_session'

let workoutId: number
let authToken: string
let exerciseId: number

const ours = (w: { name: string }) =>
  w.name === SEED_WORKOUT_NAME || w.name === SEED_SEARCH_WORKOUT_NAME || w.name === E2E_WORKOUT_NAME

test.describe('Workouts', () => {
  test.beforeAll(async ({ request, workerAuth }) => {
    authToken = workerAuth.token
    const headers = { Authorization: `Bearer ${authToken}` }

    // Idempotent seed: clear our own names first so the list stays deterministic.
    await cleanupSeed(request, authToken, `${API}/workouts?limit=100`, `${API}/workouts`, ours)

    exerciseId = (await (await request.get(`${API}/exercises?limit=1`, { headers })).json()).data[0].id

    const create = async (name: string, duration: number, exercises: unknown[]): Promise<number> => {
      const r = await request.post(`${API}/workouts`, {
        headers,
        data: { name, duration, started_at: new Date().toISOString(), exercises },
      })
      const rb = await r.json()
      if (!rb.data?.id) throw new Error(`Failed to create seed workout "${name}": ${JSON.stringify(rb)}`)
      return rb.data.id
    }
    // One logged set so the card has a volume to show.
    workoutId = await create(SEED_WORKOUT_NAME, 2700, [
      { exercise_id: exerciseId, order_index: 0, notes: '', sets: [{ set_number: 1, reps: 10, weight: 135 }] },
    ])
    await create(SEED_SEARCH_WORKOUT_NAME, 1800, [])
  })

  test.afterAll(async ({ request }) => {
    await cleanupSeed(request, authToken, `${API}/workouts?limit=100`, `${API}/workouts`, ours)
  })

  test.beforeEach(async ({ page }) => {
    await page.goto('/workouts')
  })

  test('page loads and shows workouts or empty state', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Train', exact: true })).toBeVisible()
    await expect(
      page.getByRole('link', { name: new RegExp(SEED_WORKOUT_NAME) }).or(page.getByText(/no workouts|log a workout/i)),
    ).toBeVisible()
  })

  test('log a past workout: pick an exercise and it opens as a finished workout', async ({ page, request, workerAuth }) => {
    await page.goto('/workouts/new')
    await expect(page.getByText('A workout you did', { exact: true }).first()).toBeVisible()
    await page.getByRole('button', { name: 'Nothing, I pick the exercises' }).click()
    const search = page.getByPlaceholder(/search exercises/i)
    await search.fill('bench press')
    // Create may sit before or after the matches (after, when one matches exactly); pick the catalog exercise.
    await page.getByRole('button', { name: /^(?!Create a custom exercise|How to,).*bench press/i }).first().click()
    await expect(page).toHaveURL(/\/workouts\/\d+$/)
    await expect(page.getByText(/bench press/i).locator('visible=true').first()).toBeVisible()
    await request.delete(`${API}/workouts/${page.url().split('/').pop()}`, { headers: { Authorization: `Bearer ${workerAuth.token}` } })
  })

  test('workout volume is shown in the correct unit', async ({ page }) => {
    // The seeded workout logged 10 x 135 (a fresh account defaults to lb). History draws plates;
    // the figure is on the workout's page.
    await page.goto(`/workouts/${workoutId}`)
    await expect(page.getByText(/1,350/).first()).toBeVisible()
  })

  test('delete workout shows confirm dialog', async ({ page }) => {
    await expect(page.getByText(SEED_WORKOUT_NAME)).toBeVisible({ timeout: 5000 })
    await page.getByRole('link', { name: new RegExp(SEED_WORKOUT_NAME) }).hover()
    await page.getByRole('button', { name: `Delete ${SEED_WORKOUT_NAME}` }).click()
    const dialog = page.getByRole('dialog', { name: 'Delete workout?' })
    await expect(dialog).toBeVisible({ timeout: 5000 })
    await expect(dialog.getByText(/permanently deleted/i)).toBeVisible()
    await dialog.getByRole('button', { name: /cancel/i }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByText(SEED_WORKOUT_NAME)).toBeVisible()
  })

  test('a set is changed on the workout page and stays changed', async ({ page }) => {
    await page.goto(`/workouts/${workoutId}`)
    const sets = page.getByRole('button', { name: /^Set 1, 135 lb/ })
    await sets.first().click()
    const sheet = page.getByRole('dialog')
    await sheet.getByRole('button', { name: 'Increase weight' }).click()
    await sheet.getByRole('button', { name: 'Done' }).click()
    await expect(page.getByRole('button', { name: /^Set 1, 137.5 lb/ })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('button', { name: /^Set 1, 137.5 lb/ })).toBeVisible()
    // Put back, for the tests after this one.
    await page.getByRole('button', { name: /^Set 1, 137.5 lb/ }).click()
    await sheet.getByRole('button', { name: 'Decrease weight' }).click()
    await sheet.getByRole('button', { name: 'Done' }).click()
    await expect(sets.first()).toBeVisible()
  })

  test('workout detail page loads', async ({ page }) => {
    await page.goto(`/workouts/${workoutId}`)
    await expect(page.getByText(SEED_WORKOUT_NAME).first()).toBeVisible()
    // The logged exercise's block, with its set.
    await expect(page.getByText(/135/).first()).toBeVisible()
  })

  test('search filters workout list', async ({ page }) => {
    await expect(page.getByText(SEED_SEARCH_WORKOUT_NAME).first()).toBeVisible({ timeout: 5000 })
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await page.getByPlaceholder(/search workouts/i).fill('SearchTarget')
    await expect(page.getByText(SEED_SEARCH_WORKOUT_NAME).first()).toBeVisible()
    // toHaveCount(0) auto-retries until the filtered-out item is fully gone.
    await expect(page.getByText(SEED_WORKOUT_NAME)).toHaveCount(0)
  })

  test('clearing search restores full list', async ({ page }) => {
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    const searchInput = page.getByPlaceholder(/search workouts/i)
    await searchInput.fill('SearchTarget')
    await expect(page.getByText(SEED_SEARCH_WORKOUT_NAME).first()).toBeVisible()
    await expect(page.getByText(SEED_WORKOUT_NAME)).toHaveCount(0)
    await searchInput.fill('')
    await expect(page.getByText(SEED_WORKOUT_NAME).first()).toBeVisible()
    await expect(page.getByText(SEED_SEARCH_WORKOUT_NAME).first()).toBeVisible()
  })

  test('search input stays focused while typing', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Train', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    const searchInput = page.getByPlaceholder(/search workouts/i)
    await searchInput.click()
    await searchInput.pressSequentially('Se')
    await expect(searchInput).toBeFocused()
    await expect(searchInput).toHaveValue('Se')
  })

  test('weight unit displays consistently', async ({ page }) => {
    const savedSetting = () =>
      page.waitForResponse(r => r.url().includes('/api/v1/settings') && r.request().method() === 'PUT')

    await page.goto('/settings')
    // Wait for the settings save before navigating, so /workouts reads the updated unit: a
    // real signal, not a fixed sleep.
    await Promise.all([savedSetting(), page.getByRole('button', { name: 'kg', exact: true }).click()])
    try {
      await page.goto(`/workouts/${workoutId}`)
      // 1,350 lb is about 612 kg; nothing may still say lb.
      await expect(page.getByText(/6\d\d kg/).first()).toBeVisible()
      await expect(page.getByText(/\d lb\b/)).toHaveCount(0)
    } finally {
      await page.goto('/settings')
      await Promise.all([savedSetting(), page.getByRole('button', { name: 'lb', exact: true }).click()])
    }
  })

  // Issue #40: finishing a workout that beat a routine's per-set target STAGES a
  // suggestion (target unchanged) + toasts it; approving on the routine applies it.
  test('finishing a workout that beats a routine target stages a suggestion to approve', async ({ page, request }) => {
    const headers = { Authorization: `Bearer ${authToken}` }

    // Routine with one working set targeting 5 x 100.
    const created = await request.post(`${API}/programs`, {
      headers,
      data: {
        name: PROG_PROGRESSION_NAME, notes: '',
        days: [{ order_index: 0, is_rest_day: false, name: '', exercises: [{ exercise_id: exerciseId, notes: '', rest_seconds: 90, sets: [{ set_number: 1, target_reps: 5, target_weight: 100 }] }] }],
      },
    })
    const progId = (await created.json()).data.id
    try {
      const psid = (await (await request.get(`${API}/programs/${progId}`, { headers })).json()).data.days[0].exercises[0].sets[0].id

      // A list-mode session where the logged set beat the target (105 > 100).
      const session = {
        program_id: progId,
        name: PROG_PROGRESSION_NAME,
        started_at: new Date(Date.now() - 600000).toISOString(),
        exercises: [{
          exercise_id: exerciseId,
          exercise: { id: exerciseId, name: 'Bench Press', muscle_group: 'Chest', equipment: 'barbell', category: 'strength', secondary_muscles: [], description: '', image_url: null },
          notes: '', rest_seconds: 90,
          sets: [{ set_number: 1, target_reps: 5, target_weight: 100, actual_reps: 5, actual_weight: 105, completed: true, program_set_id: psid }],
        }],
      }
      await page.addInitScript(({ sk, lk, s }: { sk: string; lk: string; s: unknown }) => {
        localStorage.setItem(sk, JSON.stringify(s))
        localStorage.setItem(lk, 'list')
      }, { sk: SESSION_KEY, lk: LAYOUT_KEY, s: session })

      await page.goto('/workouts/active')
      // Every set is done, so Finish saves at the tap, onto the finish page.
      await page.getByRole('button', { name: 'Finish', exact: true }).first().click()
      await page.waitForURL('**/workout-done')
      // The page invites a review.
      await expect(page.getByTestId('finish-review')).toBeVisible({ timeout: 5000 })

      // Staged, NOT applied: the routine target is still 100 until approved.
      const staged = await (await request.get(`${API}/programs/${progId}`, { headers })).json()
      expect(staged.data.days[0].exercises[0].sets[0].target_weight).toBe(100)
      expect(staged.data.days[0].exercises[0].sets[0].suggested_weight).toBe(105)

      // Approve on the routine: target becomes 105, suggestion cleared.
      await page.goto(`/programs/${progId}`)
      await expect(page.getByText('Ready for more on 1 exercise')).toBeVisible({ timeout: 5000 })
      await page.getByRole('button', { name: 'Use', exact: true }).click()
      // Saved once Undo has had its time.
      await expect(page.getByText('Ready for more on 1 exercise')).toHaveCount(0)
      await expect.poll(async () => (await (await request.get(`${API}/programs/${progId}`, { headers })).json()).data.days[0].exercises[0].sets[0].target_weight, { timeout: 10_000 }).toBe(105)

      const after = await (await request.get(`${API}/programs/${progId}`, { headers })).json()
      expect(after.data.days[0].exercises[0].sets[0].target_weight).toBe(105)
      expect(after.data.days[0].exercises[0].sets[0].suggested_weight ?? null).toBeNull()
    } finally {
      const wl = await (await request.get(`${API}/workouts?limit=20`, { headers })).json()
      for (const w of (wl.data ?? []).filter((x: { name: string }) => x.name === PROG_PROGRESSION_NAME)) {
        await request.delete(`${API}/workouts/${w.id}`, { headers })
      }
      await request.delete(`${API}/programs/${progId}`, { headers })
    }
  })

  // Finish saves what was done: one ticked set of three is one saved set, at its own
  // values, and the volume the app shows is that set's alone.
  const PARTIAL_NAME = 'E2E Partial Finish'
  const partialSession = (completed: boolean[]) => ({
    name: PARTIAL_NAME,
    started_at: new Date(Date.now() - 600000).toISOString(),
    exercises: [{
      exercise_id: exerciseId,
      exercise: { id: exerciseId, name: 'Bench Press', muscle_group: 'Chest', equipment: 'barbell', category: 'strength', secondary_muscles: [], description: '', image_url: null },
      notes: '', rest_seconds: 90,
      sets: completed.map((done, i) => ({ set_number: i + 1, target_reps: 8, target_weight: 100, actual_reps: 8, actual_weight: 100, completed: done })),
    }],
  })
  const savedPartials = async (request: import('@playwright/test').APIRequestContext) => {
    const wl = await (await request.get(`${API}/workouts?limit=50`, { headers: { Authorization: `Bearer ${authToken}` } })).json()
    return (wl.data ?? []).filter((w: { name: string }) => w.name === PARTIAL_NAME)
  }

  test('finishing with one of three sets done saves only that set', async ({ page, request }) => {
    const headers = { Authorization: `Bearer ${authToken}` }
    try {
      await page.addInitScript(({ sk, lk, s }: { sk: string; lk: string; s: unknown }) => {
        localStorage.setItem(sk, JSON.stringify(s))
        localStorage.setItem(lk, 'list')
      }, { sk: SESSION_KEY, lk: LAYOUT_KEY, s: partialSession([true, false, false]) })

      await page.goto('/workouts/active')
      await page.getByRole('button', { name: 'Finish', exact: true }).first().click()
      const sheet = page.getByRole('dialog', { name: 'Finish with 2 sets open?' })
      await expect(sheet.getByText('1 set is saved. The open ones are not.')).toBeVisible()
      await sheet.getByRole('button', { name: 'Finish', exact: true }).click()
      await page.waitForURL('**/workout-done')

      const saved = await savedPartials(request)
      expect(saved).toHaveLength(1)
      const detail = (await (await request.get(`${API}/workouts/${saved[0].id}`, { headers })).json()).data
      const sets = detail.exercises.flatMap((e: { sets: unknown[] }) => e.sets)
      expect(sets).toHaveLength(1)
      expect(sets[0]).toMatchObject({ set_number: 1, reps: 8, weight: 100 })

      // 8 x 100 lb = 800, not the three-set 2,400.
      await page.goto(`/workouts/${saved[0].id}`)
      await expect(page.getByText(/(^|, )800 lb(,|$)/).first()).toBeVisible()
    } finally {
      for (const w of await savedPartials(request)) await request.delete(`${API}/workouts/${w.id}`, { headers })
    }
  })

  test('with no set done, Finish offers Discard and saves nothing', async ({ page, request }) => {
    const headers = { Authorization: `Bearer ${authToken}` }
    try {
      await page.addInitScript(({ sk, lk, s }: { sk: string; lk: string; s: unknown }) => {
        localStorage.setItem(sk, JSON.stringify(s))
        localStorage.setItem(lk, 'list')
      }, { sk: SESSION_KEY, lk: LAYOUT_KEY, s: partialSession([false, false, false]) })

      await page.goto('/workouts/active')
      await page.getByRole('button', { name: 'Finish', exact: true }).first().click()
      const sheet = page.getByRole('dialog', { name: 'Nothing done yet' })
      await expect(sheet.getByText('No set is ticked', { exact: false })).toBeVisible()
      await expect(sheet.getByRole('button', { name: 'Finish', exact: true })).toHaveCount(0)
      await sheet.getByRole('button', { name: 'Leave without saving', exact: true }).click()
      await page.waitForURL('**/workouts')

      expect(await savedPartials(request)).toHaveLength(0)
    } finally {
      for (const w of await savedPartials(request)) await request.delete(`${API}/workouts/${w.id}`, { headers })
    }
  })

  // /workout/active and /workout/start moved under /workouts (C09). Old bookmarks and the
  // installed PWA's start URL must keep landing on the same screen.
  test('the old /workout/active URL redirects to /workouts/active', async ({ page }) => {
    await page.goto('/workout/active')
    await expect(page).toHaveURL(/\/workouts\/active$/)
  })
})

// -- Gym Mode (active workout route, alternative layout) ---------------------------------

// @mobile: Gym Mode is the mobile-first full-screen workout UX; run it on the iPhone profile
// as well (the full suite also runs it on chromium at desktop width).
test.describe('Gym Mode', { tag: '@mobile' }, () => {
  test.beforeAll(async ({ request, workerAuth }) => {
    const res = await request.get(`${API}/exercises?limit=1`, { headers: { Authorization: `Bearer ${workerAuth.token}` } })
    exerciseId = (await res.json()).data[0].id
  })

  const set = (n: number, reps = 5, weight = 100) =>
    ({ set_number: n, target_reps: reps, target_weight: weight, actual_reps: reps, actual_weight: weight, completed: false })

  const ex = (name: string, group: string, sets: unknown[]) => ({
    exercise_id: exerciseId,
    exercise: { id: exerciseId, name, muscle_group: group, equipment: 'barbell', category: 'strength', secondary_muscles: [], description: '', image_url: null },
    notes: '',
    sets,
  })

  // An init script runs on every full load. Seeding only when nothing is stored lets the
  // refresh test see what the app persisted instead of the seed again.
  function seedGym(page: Page, name: string, exercises: unknown[]) {
    const session = { name, started_at: new Date().toISOString(), exercises }
    return page.addInitScript(({ sk, lk, s }: { sk: string; lk: string; s: unknown }) => {
      if (localStorage.getItem(sk)) return
      localStorage.setItem(sk, JSON.stringify(s))
      localStorage.setItem(lk, 'gym')
    }, { sk: SESSION_KEY, lk: LAYOUT_KEY, s: session })
  }

  const dialog = (page: Page) => page.getByRole('dialog', { name: 'Workout' })
  const button = (page: Page, name: string | RegExp) => dialog(page).getByRole('button', { name })
  const pill = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^Back to ${name}, `) }).locator('visible=true')
  // The one button that logs a set; its words name the set.
  const logButton = (page: Page) => dialog(page).getByTestId('gym-main-button')

  // Minimize is the chevron at the top left; Discard lives in the workout menu.
  async function exitMenu(page: Page, item: 'Minimize' | 'Discard workout') {
    if (item === 'Minimize') return button(page, 'Minimize').click()
    await button(page, 'More options').click()
    await page.getByRole('menuitem', { name: item }).click()
  }

  async function openGym(page: Page) {
    await page.goto('/workouts/active')
    await expect(dialog(page)).toBeVisible({ timeout: 5000 })
    await expect(logButton(page)).toBeVisible()
  }

  test('the plate is the default, and the workout remembers a list', async ({ page }) => {
    await seedGym(page, 'E2E Layout Test', [ex('Bench Press', 'Chest', [set(1)])])
    // Wide, the list stands beside the plate and there is nothing to switch.
    await page.setViewportSize({ width: 390, height: 844 })
    await openGym(page)
    await page.getByRole('button', { name: 'Show as a list' }).click()
    expect(await page.evaluate(k => localStorage.getItem(k), LAYOUT_KEY)).toBe('list')

    await page.reload()
    await expect(page.getByRole('button', { name: 'Show one set at a time' })).toBeVisible()
    expect(await page.evaluate(k => localStorage.getItem(k), LAYOUT_KEY)).toBe('list')

    await page.getByRole('button', { name: 'Show one set at a time' }).click()
    expect(await page.evaluate(k => localStorage.getItem(k), LAYOUT_KEY)).toBe('gym')
  })

  test('gym mode overlay opens when navigating to active workout', async ({ page }) => {
    await seedGym(page, 'E2E Gym Test', [ex('Bench Press', 'Chest', [set(1)])])
    await openGym(page)
    await expect(logButton(page)).toHaveText('Set 1 done')
  })

  // The overlay covers the app but was not announced as covering it. aria-modal tells
  // assistive tech to ignore what is behind; focus containment is what actually stops Tab
  // walking into it. Without it, Finish and Remove set are invisible but still reachable by
  // keyboard, and pressing one of them mid-workout is unrecoverable.
  test('the gym overlay is a modal dialog and focus never leaves it', async ({ page }) => {
    await seedGym(page, 'E2E A11y Test', [ex('Bench Press', 'Chest', [set(1)])])
    // A dialog below the wide layout; beside the side column it is part of the page.
    await page.setViewportSize({ width: 800, height: 900 })
    await openGym(page)
    await expect(dialog(page)).toHaveAttribute('aria-modal', 'true')

    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab')
      const escaped = await page.evaluate(() => {
        const el = document.activeElement
        if (!el || el === document.body) return false
        return el.closest('[role="dialog"]') === null
      })
      expect(escaped, `Tab #${i + 1} escaped from the dialog`).toBe(false)
    }
  })

  test('gym mode cancel button shows confirm dialog', async ({ page }) => {
    await seedGym(page, 'E2E Cancel Test', [ex('Bench Press', 'Chest', [set(1)])])
    await openGym(page)

    await exitMenu(page, 'Discard workout')
    const confirm = page.getByRole('dialog').filter({ hasText: 'Discard the workout?' })
    await expect(confirm).toBeVisible({ timeout: 3000 })
    await confirm.getByRole('button', { name: 'Go on training' }).click()
    await expect(confirm).toHaveCount(0)
    await expect(logButton(page)).toBeVisible()
  })

  test('gym mode opens on the set, with How to in the place of the plate', async ({ page }) => {
    await seedGym(page, 'E2E Navigation Test', [ex('Squat', 'Legs', [set(1)])])
    await openGym(page)
    await expect(dialog(page).getByText('Reps').first()).toBeVisible()

    await dialog(page).getByRole('button', { name: 'How to', exact: true }).click()
    await expect(dialog(page).getByTestId('how-to-view')).toBeVisible()
    await dialog(page).getByRole('button', { name: 'Close', exact: true }).click()
    await expect(dialog(page).getByTestId('how-to-view')).toHaveCount(0)
    await expect(logButton(page)).toBeVisible()
  })

  test('gym mode minimize shows the way back', async ({ page }) => {
    await seedGym(page, 'E2E Minimize Test', [ex('Deadlift', 'Back', [set(1, 3, 150)])])
    await openGym(page)

    await exitMenu(page, 'Minimize')
    await expect(dialog(page)).toHaveCount(0)
    await expect(pill(page, 'E2E Minimize Test')).toBeVisible()

    await pill(page, 'E2E Minimize Test').click()
    await expect(logButton(page)).toBeVisible()
  })

  test('gym mode set stepper updates reps input', async ({ page }) => {
    await seedGym(page, 'E2E Stepper Test', [ex('OHP', 'Shoulders', [{ ...set(1, 8, 60), actual_reps: 0, actual_weight: 0 }])])
    await openGym(page)

    // The plate's own field; wide, the list beside it has one for the set too.
    const reps = dialog(page).getByRole('textbox', { name: 'Reps', exact: true })
    // NumberField selects its text on focus in a setTimeout(0); type after that tick.
    await reps.click()
    await page.evaluate(() => new Promise(r => setTimeout(r, 0)))
    await reps.fill('7')
    await expect(reps).toHaveValue('7')
  })

  test('gym mode complete set marks it done', async ({ page }) => {
    // Single set: once logged its plate reads done and nothing is left to do.
    await seedGym(page, 'E2E Complete Test', [ex('Row', 'Back', [set(1, 5, 80)])])
    await openGym(page)

    await logButton(page).click()
    await expect(button(page, /^Set 1, done/)).toBeVisible()
    await expect(logButton(page)).toHaveText('Finish workout')
  })

  test('gym mode can complete sets while the rest timer is running or paused', async ({ page }) => {
    await seedGym(page, 'E2E Complete During Rest', [ex('Bench Press', 'Chest', [set(1), set(2), set(3)])])
    await page.addInitScript(() => {
      localStorage.setItem('lyftr_rest_enabled', 'true')
      localStorage.setItem('lyftr_rest_seconds', '90')
    })
    await openGym(page)

    const complete = logButton(page)
    await complete.click()
    await expect(button(page, 'Pause rest timer')).toBeVisible()
    await button(page, 'Shorten rest by 15 seconds').click()
    await button(page, 'Shorten rest by 15 seconds').click()

    // The button is no set while the rest runs: it starts the next one, and then logs it.
    await expect(complete).toHaveText('Start set 2')
    // Past the guard that takes two quick presses for one double tap (DOUBLE_MS, ExercisePage).
    await page.waitForTimeout(500)
    await complete.click()
    await expect(complete).toHaveText('Set 2 done')
    await page.waitForTimeout(500)
    await complete.click()
    await expect(complete).toHaveText('Start set 3')
    await expect(dialog(page).getByText(/^1:(?:2[0-9]|30)$/)).toBeVisible()
    await button(page, 'Pause rest timer').click()
    await expect(button(page, 'Resume rest timer')).toBeVisible()

    await page.waitForTimeout(500)
    await complete.click()
    await expect(complete).toHaveText('Set 3 done')
    await page.waitForTimeout(500)
    await complete.click()
    await expect(complete).toHaveText('Finish workout')
    // Nothing is left to do, so no rest runs on.
    await expect(button(page, 'Pause rest timer')).toHaveCount(0)
    await expect(button(page, 'Resume rest timer')).toHaveCount(0)
    await expect.poll(() => page.evaluate(key => {
      const session = JSON.parse(localStorage.getItem(key)!)
      return session.exercises[0].sets.filter((s: { completed: boolean }) => s.completed).length
    }, SESSION_KEY)).toBe(3)
  })

  // #193: the rest panel used to float over the how-to's button. It has its own place above it.
  test('How to keeps the rest clock and the main button, and the main button closes it', async ({ page }) => {
    await seedGym(page, 'E2E Rest Dock Test', [ex('Bench Press', 'Chest', [set(1), set(2)])])
    await page.addInitScript(() => localStorage.setItem('lyftr_rest_enabled', 'true'))
    await openGym(page)
    await logButton(page).click()
    await dialog(page).getByRole('button', { name: 'How to', exact: true }).click()

    const skip = button(page, /^skip$/i)
    await expect(skip).toHaveCount(1)
    const ctaBox = (await logButton(page).boundingBox())!
    const skipBox = (await skip.boundingBox())!
    expect(skipBox.y + skipBox.height).toBeLessThanOrEqual(ctaBox.y)
    await page.waitForTimeout(500)
    await logButton(page).click()
    await expect(dialog(page).getByTestId('how-to-view')).toHaveCount(0)
  })

  test('gym mode restores phase after minimize and reopen', async ({ page }) => {
    await seedGym(page, 'E2E Restore Test', [
      ex('Exercise One', 'Chest', [set(1)]),
      ex('Exercise Two', 'Back', [set(1, 5, 80)]),
    ])
    await openGym(page)

    await swipeExercise(page, dialog(page), 1)
    await expect(dialog(page).getByText('Exercise Two').first()).toBeVisible()

    await exitMenu(page, 'Minimize')
    await expect(pill(page, 'E2E Restore Test')).toBeVisible()

    // The phase is persisted in the gym store, so the pill resumes where the lifter was.
    await pill(page, 'E2E Restore Test').click()
    await expect(dialog(page).getByText('Exercise Two').first()).toBeVisible()
  })

  test('gym mode restores phase after page refresh', async ({ page }) => {
    await seedGym(page, 'E2E Refresh Test', [
      ex('Squat', 'Legs', [set(1)]),
      ex('Deadlift', 'Back', [set(1, 3, 140)]),
    ])
    await openGym(page)

    await swipeExercise(page, dialog(page), 1)
    await expect(dialog(page).getByText('Deadlift').first()).toBeVisible()
    await expect(logButton(page)).toBeVisible()

    await exitMenu(page, 'Minimize')
    // Minimizing replaces /workouts/active with /workouts; reloading before that lands would
    // reload the overlay's own URL.
    await expect(dialog(page)).toHaveCount(0)
    await expect(page).toHaveURL(/\/workouts$/)
    await page.reload()

    // The pill reopens on the sets phase for Deadlift.
    await expect(pill(page, 'E2E Refresh Test')).toBeVisible({ timeout: 5000 })
    await pill(page, 'E2E Refresh Test').click()
    await expect(dialog(page).getByText('Deadlift').first()).toBeVisible()
    await expect(logButton(page)).toBeVisible()
  })
})

// -- List layout rest timer ----------------------------------------------------------------

test.describe('List layout rest timer', () => {
  test.beforeAll(async ({ request, workerAuth }) => {
    const res = await request.get(`${API}/exercises?limit=1`, { headers: { Authorization: `Bearer ${workerAuth.token}` } })
    exerciseId = (await res.json()).data[0].id
  })

  function seedList(page: Page, restEnabled: boolean) {
    const sets = [1, 2].map(n => ({ set_number: n, target_reps: 5, target_weight: 100, actual_reps: 5, actual_weight: 100, completed: false }))
    const session = {
      name: 'E2E List Rest', started_at: new Date().toISOString(),
      exercises: [{
        exercise_id: exerciseId,
        exercise: { id: exerciseId, name: 'Bench Press', muscle_group: 'Chest', equipment: 'barbell', category: 'strength', secondary_muscles: [], description: '', image_url: null },
        notes: '', rest_seconds: 20, sets,
      }],
    }
    return page.addInitScript(({ sk, lk, s, on }: { sk: string; lk: string; s: unknown; on: boolean }) => {
      if (localStorage.getItem(sk)) return
      localStorage.setItem(sk, JSON.stringify(s))
      localStorage.setItem(lk, 'list')
      localStorage.setItem('lyftr_rest_enabled', String(on))
    }, { sk: SESSION_KEY, lk: LAYOUT_KEY, s: session, on: restEnabled })
  }

  test('ticking a set starts the rest strip, un-ticking dismisses it, and the strip never covers Add exercise', async ({ page }) => {
    await seedList(page, true)
    await page.goto('/workouts/active')
    const pause = page.getByRole('button', { name: 'Pause rest timer' })
    await expect(pause).toHaveCount(0)

    await page.getByRole('button', { name: /^Complete set 1/ }).click()
    await expect(pause).toBeVisible()
    await expect(page.getByText(/^0:(?:1[0-9]|20)$/)).toBeVisible()
    const add = page.getByRole('button', { name: 'Add exercise' })
    await add.scrollIntoViewIfNeeded()
    await expect(add).toBeVisible()
    const addBox = await add.boundingBox()
    const bannerBox = await page.getByTestId('gym-rest-strip').boundingBox()
    expect(addBox).not.toBeNull()
    expect(bannerBox).not.toBeNull()
    expect(addBox!.y + addBox!.height).toBeLessThanOrEqual(bannerBox!.y)

    await page.getByRole('button', { name: /^Completed set 1/ }).click()
    await expect(pause).toHaveCount(0)
  })

  // Supersets (#227): the rest belongs to the end of a round, not to each exercise.
  test('in a superset no rest starts after A1, and one starts after B1', async ({ page }) => {
    const sets = [1, 2].map(n => ({ set_number: n, target_reps: 5, target_weight: 100, actual_reps: 5, actual_weight: 100, completed: false }))
    const member = (name: string, rest: number) => ({
      exercise_id: exerciseId,
      exercise: { id: exerciseId, name, muscle_group: 'Chest', equipment: 'barbell', category: 'strength', secondary_muscles: [], description: '', image_url: null },
      notes: '', rest_seconds: rest, superset_group: 1, sets,
    })
    const session = { name: 'E2E Superset Rest', started_at: new Date().toISOString(), exercises: [member('Bench Press', 90), member('Barbell Row', 20)] }
    await page.addInitScript(({ sk, lk, s }: { sk: string; lk: string; s: unknown }) => {
      if (localStorage.getItem(sk)) return
      localStorage.setItem(sk, JSON.stringify(s))
      localStorage.setItem(lk, 'list')
      localStorage.setItem('lyftr_rest_enabled', 'true')
    }, { sk: SESSION_KEY, lk: LAYOUT_KEY, s: session })
    await page.goto('/workouts/active')
    const pause = page.getByRole('button', { name: 'Pause rest timer' })

    await page.getByRole('button', { name: 'Complete set 1, Bench Press' }).click()
    await expect(page.getByRole('button', { name: 'Completed set 1, Bench Press' })).toBeVisible()
    await expect(pause).toHaveCount(0)
    await expect(page.getByTestId('gym-announcement')).toContainText('Next: Barbell Row, set 1')

    await page.getByRole('button', { name: 'Complete set 1, Barbell Row' }).click()
    await expect(pause).toBeVisible()
    // The length is the last member's own rest (20s).
    await expect(page.getByText(/^0:(?:1[0-9]|20)$/)).toBeVisible()

    await page.getByRole('button', { name: 'Completed set 1, Barbell Row' }).click()
    await expect(pause).toHaveCount(0)
  })

  test('with the rest timer off, ticking a set shows no banner', async ({ page }) => {
    await seedList(page, false)
    await page.goto('/workouts/active')
    await page.getByRole('button', { name: /^Complete set 1/ }).click()
    await expect(page.getByRole('button', { name: /^Completed set 1/ })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Pause rest timer' })).toHaveCount(0)
  })
})
