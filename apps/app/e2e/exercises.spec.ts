import { test, expect } from './fixtures'
import { API_BASE as API } from './config'
import { cleanupSeed } from './seedHelpers'

// Ports web/e2e/exercises.spec.ts one test to one test. Differences from the Vite app:
//  - the detail page is /workouts/exercise/:id now (/exercises/:id redirects there, and
//    the redirect itself is covered by the legacy-route specs, not here);
//  - the Expo page's history block says your best, "Every time", "How it moved" and the heaviest
//    for each number of reps (the Vite page had a "Your Best" card).

const DRAWN = 'Barbell Bench Press - Medium Grip'

let authToken: string
let exerciseId: number
let workoutId: number
let workoutId2: number

test.describe('Exercise Detail', () => {
  test.beforeAll(async ({ request, workerAuth }) => {
    authToken = workerAuth.token

    // Find a real exercise ID to use
    const exRes = await request.get(`${API}/exercises?equipment=barbell&limit=1`, {
      headers: { Authorization: `Bearer ${authToken}` }
    })
    const exBody = await exRes.json()
    exerciseId = exBody.data[0].id

    // Idempotent seed (defensive — keeps history deterministic across runs).
    await cleanupSeed(request, authToken, `${API}/workouts?limit=100`, `${API}/workouts`,
      w => typeof w.name === 'string' && w.name.startsWith('E2E Exercise History Seed'))

    // Seed two workouts on different days so history.length >= 2 (chart requires 2+ points)
    const yesterday = new Date(Date.now() - 86400000).toISOString()
    const w1 = await request.post(`${API}/workouts`, {
      headers: { Authorization: `Bearer ${authToken}` },
      data: {
        name: 'E2E Exercise History Seed 1',
        duration: 1800,
        started_at: yesterday,
        exercises: [{ exercise_id: exerciseId, notes: '', sets: [{ set_number: 1, reps: 5, weight: 100 }] }]
      }
    })
    workoutId = (await w1.json()).data.id

    const w2 = await request.post(`${API}/workouts`, {
      headers: { Authorization: `Bearer ${authToken}` },
      data: {
        name: 'E2E Exercise History Seed 2',
        duration: 1800,
        started_at: new Date().toISOString(),
        exercises: [{ exercise_id: exerciseId, notes: '', sets: [{ set_number: 1, reps: 5, weight: 110 }] }]
      }
    })
    workoutId2 = (await w2.json()).data.id
  })

  test.afterAll(async ({ request }) => {
    const headers = { Authorization: `Bearer ${authToken}` }
    if (workoutId) await request.delete(`${API}/workouts/${workoutId}`, { headers })
    if (workoutId2) await request.delete(`${API}/workouts/${workoutId2}`, { headers })
  })

  test('exercise detail page loads', async ({ page }) => {
    await page.goto(`/workouts/exercise/${exerciseId}`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })

  // NOTE: the GET /exercises/:id/prs and /history API-contract tests were moved to
  // Go integration tests (controllers/exercises_test.go: TestGetExercisePRs_*,
  // TestGetExerciseHistory_*), which assert exact values deterministically. The
  // beforeAll seeding stays — the UI tests below depend on it.

  test('exercise detail shows records when history exists', async ({ page }) => {
    await page.goto(`/workouts/exercise/${exerciseId}`)
    await expect(page.getByText('Heaviest for each number of reps')).toBeVisible({ timeout: 5000 })
    // The best is the heavier of the two seeded sets.
    await expect(page.getByText('110 × 5', { exact: true }).first()).toBeVisible()
  })

  test('exercise detail shows the progress chart when history exists', async ({ page }) => {
    await page.goto(`/workouts/exercise/${exerciseId}`)
    await expect(page.getByText('How it moved')).toBeVisible({ timeout: 5000 })
    await expect(page.getByRole('img', { name: 'Est. max' })).toBeVisible()
  })

  test('the recent workouts open the full list', async ({ page }) => {
    await page.goto(`/workouts/exercise/${exerciseId}`)
    await page.getByRole('link', { name: /^See all \d+ workouts?$/ }).click()
    await expect(page).toHaveURL(new RegExp(`/workouts/exercise/${exerciseId}/workouts$`))
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Every time')
  })

  // One of the exercises with a drawn figure; the others show the body, which stands still.
  test('the large picture moves, and can be paused', async ({ page, request }) => {
    const headers = { Authorization: `Bearer ${authToken}` }
    const found = (await (await request.get(`${API}/exercises?q=${encodeURIComponent(DRAWN)}&limit=5`, { headers })).json()).data as { id: number; name: string }[]
    const drawn = found.find((e) => e.name === DRAWN)
    expect(drawn, `${DRAWN} is in the stub's catalogue`).toBeTruthy()
    await page.goto(`/workouts/exercise/${drawn!.id}`)
    await page.getByRole('button', { name: 'Pause the movement' }).click()
    await expect(page.getByRole('button', { name: 'Play the movement' })).toBeVisible()
  })

  test('muscle diagram renders', async ({ page }) => {
    await page.goto(`/workouts/exercise/${exerciseId}`)
    await expect(page.getByText('Muscles', { exact: true })).toBeVisible()
  })
})

// The wide browser keeps its query and filters in the URL (q, muscle, equipment) with history
// replace, so a reload or Back restores them. lists.spec.ts covers the query and muscle round
// trip and the history behaviour; this pins the equipment param and that all three compose.
test.describe('Exercise browser URL filters', () => {
  test('q, muscle and equipment all survive a reload and clear independently', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/workouts/exercises?q=press&muscle=chest&equipment=barbell')
    const search = page.getByPlaceholder('Search exercises…').locator('visible=true')
    await expect(search).toHaveValue('press')
    // A whole part of the body is marked on its own chip; only the rest is listed to take off.
    const chest = page.getByRole('button', { name: 'Chest', exact: true })
    await expect(chest).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: 'Remove filter: Chest' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Remove filter: Barbell' })).toBeVisible()

    await page.reload()
    await expect(search).toHaveValue('press')
    await expect(chest).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: 'Remove filter: Barbell' })).toBeVisible()

    await page.getByRole('button', { name: 'Remove filter: Barbell' }).click()
    await expect(page).not.toHaveURL(/equipment=/)
    await expect(page).toHaveURL(/muscle=chest/)
    await expect(page).toHaveURL(/q=press/)
  })
})

// Scrolling the library to its end pages through the whole catalogue. The stub catalogue CI
// serves holds 72 exercises, so at 50 a page this reaches page 2 and its last row; the third
// page and beyond are pinned in jest (ExerciseBrowser.test.tsx, useServerList.test.ts).
test.describe('Exercise browser paging', () => {
  test('scrolling to the end loads the next page and reaches the last exercise', async ({ page, request, workerAuth }) => {
    const headers = { Authorization: `Bearer ${workerAuth.token}` }
    const second = (await (await request.get(`${API}/exercises?limit=50&page=2`, { headers })).json()).data
    // A short second page is what lets the footer go: this pins the stub's size, so a change to
    // it fails here with a reason rather than on the footer below.
    expect(second.length).toBeGreaterThan(0)
    expect(second.length).toBeLessThan(50)
    const last: string = second[second.length - 1].name

    await page.setViewportSize({ width: 390, height: 844 })
    const pageTwo = page.waitForRequest((r) => r.url().includes('/exercises?') && r.url().includes('page=2'))
    await page.goto('/workouts/exercises')
    await expect(page.locator('a[href^="/workouts/exercise/"]').first()).toBeVisible()
    // The list opens on what this account has trained, which other specs may have added to.
    await page.getByRole('button', { name: 'All', exact: true }).click()

    await expect(async () => {
      await page.mouse.move(195, 600)
      await page.mouse.wheel(0, 4000)
      await expect(page.getByText(last, { exact: true })).toBeVisible({ timeout: 500 })
    }).toPass({ timeout: 20_000 })
    await pageTwo
    await expect(page.getByText('Loading more…')).toHaveCount(0)
  })
})
