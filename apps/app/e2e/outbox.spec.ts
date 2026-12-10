import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { API_BASE as API } from './config'
import { cleanupSeed } from './seedHelpers'
import { blackhole, gateway, revoked, lostResponse } from './faults'

// The offline outbox, end to end: a workout finished with no answer from the server is kept
// on the phone, shown with the not-uploaded icon, survives a reload, and uploads exactly once.
//
// Faults are a black hole and a swallowed response, never a stopped server: that answers
// ECONNREFUSED at once and hides this whole class (CLAUDE.md, "Failing Requests"). Where a
// test needs the upload to run, it reloads: the app start is itself an upload trigger, and a
// reload also ends the request the fault is still holding, as closing the app would.
const NAME = 'E2E Outbox Workout'
const SESSION_KEY = 'lyftr_active_session'

let token: string
let email: string
let exerciseId: number

const ours = (w: { name: string }) => w.name === NAME
const saved = async (request: import('@playwright/test').APIRequestContext) => {
  const r = await request.get(`${API}/workouts?limit=50`, { headers: { Authorization: `Bearer ${token}` } })
  return ((await r.json()).data ?? []).filter(ours)
}

// Seeded once per browser context: a reload must not bring a finished session back.
const seedSession = (page: Page) =>
  page.addInitScript(({ key, name, exercise }: { key: string; name: string; exercise: number }) => {
    if (localStorage.getItem('e2e_outbox_seeded')) return
    localStorage.setItem('e2e_outbox_seeded', '1')
    localStorage.setItem('lyftr_workout_layout', 'list')
    localStorage.setItem(key, JSON.stringify({
      name,
      client_id: crypto.randomUUID(),
      started_at: new Date(Date.now() - 600000).toISOString(),
      exercises: [{
        exercise_id: exercise,
        exercise: { id: exercise, name: 'Bench Press', muscle_group: 'Chest', equipment: 'barbell', category: 'strength', secondary_muscles: [], description: '', image_url: null },
        notes: '', rest_seconds: 90,
        sets: [{ set_number: 1, target_reps: 8, target_weight: 100, actual_reps: 8, actual_weight: 100, completed: true }],
      }],
    }))
  }, { key: SESSION_KEY, name: NAME, exercise: exerciseId })

const finish = async (page: Page) => {
  await page.goto('/workouts/active')
  await page.getByRole('button', { name: 'Finish', exact: true }).first().click()
  await page.getByRole('dialog', { name: 'Finish Workout?' }).getByRole('button', { name: 'Finish', exact: true }).click()
}

test.describe('Finish without signal', () => {
  test.beforeAll(async ({ request, workerAuth }) => {
    token = workerAuth.token
    email = workerAuth.email
    const headers = { Authorization: `Bearer ${token}` }
    exerciseId = (await (await request.get(`${API}/exercises?limit=1`, { headers })).json()).data[0].id
  })

  test.beforeEach(async ({ request }) => {
    await cleanupSeed(request, token, `${API}/workouts?limit=100`, `${API}/workouts`, ours)
  })

  test.afterEach(async ({ request }) => {
    await cleanupSeed(request, token, `${API}/workouts?limit=100`, `${API}/workouts`, ours)
  })

  test('a black hole lands on the list with the workout queued, it survives a reload and uploads once', async ({ page, request }) => {
    await blackhole(page, '**/api/v1/**')
    await seedSession(page)
    await finish(page)

    await page.waitForURL('**/workouts', { timeout: 15000 })
    await expect(page.getByTestId('workout-status-pending')).toBeVisible()
    await expect(page.getByText('Saved on this phone')).toBeVisible()

    // Still silent after a reload: the card is there while the list itself cannot load.
    await page.reload()
    await expect(page.getByTestId('workout-status-pending')).toBeVisible()
    expect(await saved(request)).toHaveLength(0)

    // Signal returns; the app start uploads it by itself.
    await page.unroute('**/api/v1/**')
    await page.reload()
    await expect(page.getByTestId('workout-status-pending')).toHaveCount(0, { timeout: 20000 })
    await expect.poll(async () => (await saved(request)).length).toBe(1)
    await expect(page.getByText(NAME).first()).toBeVisible()
  })

  test('a lost response does not make a second workout', async ({ page, request }) => {
    lostResponse(page, '**/api/v1/workouts**')
    await seedSession(page)
    await finish(page)

    await page.waitForURL('**/workouts', { timeout: 15000 })
    await expect(page.getByTestId('workout-status-pending')).toBeVisible()
    // The server did commit it: only the answer was lost.
    await expect.poll(async () => (await saved(request)).length).toBe(1)

    await page.unroute('**/api/v1/workouts**')
    await page.reload()
    await expect(page.getByTestId('workout-status-pending')).toHaveCount(0, { timeout: 20000 })
    expect(await saved(request)).toHaveLength(1)
  })

  test('a workout deleted while its lost-answer retry waits is not brought back', async ({ page, request }) => {
    lostResponse(page, '**/api/v1/workouts**')
    await seedSession(page)
    await finish(page)

    await page.waitForURL('**/workouts', { timeout: 15000 })
    await expect(page.getByTestId('workout-status-pending')).toBeVisible()
    await expect.poll(async () => (await saved(request)).length).toBe(1)
    // Deleted elsewhere (the web, another phone) while this phone still holds the save.
    const [w] = await saved(request)
    expect((await request.delete(`${API}/workouts/${w.id}`, { headers: { Authorization: `Bearer ${token}` } })).ok()).toBe(true)

    await page.unroute('**/api/v1/workouts**')
    await page.reload()
    await expect(page.getByTestId('workout-status-pending')).toHaveCount(0, { timeout: 20000 })
    expect(await saved(request)).toHaveLength(0)
  })

  test('a 502 keeps the workout queued and the user signed in', async ({ page, request }) => {
    await gateway(page, '**/api/v1/workouts**')
    await seedSession(page)
    await finish(page)

    await page.waitForURL('**/workouts', { timeout: 15000 })
    await expect(page.getByTestId('workout-status-pending')).toBeVisible()
    await expect(page.getByRole('navigation')).toBeVisible()
    expect(page.url()).not.toContain('/login')
    expect(await page.evaluate(() => window.localStorage.getItem('access_token'))).toBeTruthy()
    expect(await saved(request)).toHaveLength(0)
  })

  test('a revoked session signs out, keeps the workout, and uploads it after the next sign-in', async ({ page, request }) => {
    await blackhole(page, '**/api/v1/**')
    await seedSession(page)
    await finish(page)
    await page.waitForURL('**/workouts', { timeout: 15000 })
    await expect(page.getByTestId('workout-status-pending')).toBeVisible()

    // Reload first, still silent: unrouting would release the request the black hole is holding
    // and let it through. Then the signal returns, but the server has revoked the session: the
    // one answer that ends it.
    await page.reload()
    await expect(page.getByTestId('workout-status-pending')).toBeVisible()
    await page.unroute('**/api/v1/**')
    await revoked(page, '**/api/v1/workouts**')
    await revoked(page, '**/api/v1/auth/refresh**')
    await page.reload()
    await expect(page.getByRole('button', { name: /sign in/i })).toBeVisible({ timeout: 20000 })
    const kept = await page.evaluate(() => ({ keys: Object.keys(window.localStorage), outbox: window.localStorage.getItem('lyftr_workout_outbox') }))
    expect(kept.outbox, `storage keys: ${kept.keys.join(',')}; on the server: ${(await saved(request)).length}`).toBeTruthy()
    expect(await saved(request)).toHaveLength(0)

    await page.unroute('**/api/v1/workouts**')
    await page.unroute('**/api/v1/auth/refresh**')
    await page.locator('#email').locator('visible=true').fill(email)
    await page.locator('#password').locator('visible=true').fill('password123')
    await page.getByRole('button', { name: /sign in/i }).click()

    await expect.poll(async () => (await saved(request)).length, { timeout: 20000 }).toBe(1)
  })
})
