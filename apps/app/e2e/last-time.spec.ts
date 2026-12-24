import type { APIRequestContext, Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { API_BASE as API } from './config'
import { cleanupSeed } from './seedHelpers'
import { blackholeUntilSignal } from './faults'

// Last time's numbers: a program with no weights shows and starts from what the workout before
// it used, and does so with no signal from the copy kept on the phone.
const NAME = 'E2E Last Time'

let token: string
let programId: number

const ours = (w: { name: string }) => w.name.startsWith(NAME)
const clean = async (request: APIRequestContext) => {
  await cleanupSeed(request, token, `${API}/workouts?limit=100`, `${API}/workouts`, ours)
  await cleanupSeed(request, token, `${API}/programs`, `${API}/programs`, ours)
}

const startFromProgram = async (page: Page) => {
  await page.goto(`/programs/${programId}`)
  await page.getByRole('button', { name: 'Start A', exact: true }).click()
  await page.waitForURL('**/workouts/active')
}

const expectLastTime = async (page: Page) => {
  await expect(page.getByTestId('last-time').first()).toHaveText('Last time 185 lb × 8')
  await expect(page.getByLabel(/^Weight, set 1,/)).toHaveValue('185')
}

test.describe('Last time', () => {
  test.beforeAll(async ({ request, workerAuth }) => {
    token = workerAuth.token
    const headers = { Authorization: `Bearer ${token}` }
    await clean(request)
    // An exercise of its own: other files on this worker log workouts too.
    const made = await request.post(`${API}/exercises`, { headers, data: { name: `${NAME} ${Date.now()}`, muscle_group: 'chest' } })
    expect(made.ok()).toBeTruthy()
    const exercise = (await made.json()).data.id
    const workout = await request.post(`${API}/workouts`, {
      headers,
      data: {
        name: `${NAME} first`, duration: 1800, started_at: new Date(Date.now() - 86400000).toISOString(),
        exercises: [{ exercise_id: exercise, sets: [{ set_number: 1, reps: 8, weight: 185 }] }],
      },
    })
    expect(workout.ok()).toBeTruthy()
    const program = await request.post(`${API}/programs`, {
      headers,
      data: { name: NAME, days: [{ name: 'A', exercises: [{ exercise_id: exercise, sets: [{ set_number: 1, target_reps: 8 }] }] }] },
    })
    expect(program.ok()).toBeTruthy()
    programId = (await program.json()).data.id
  })

  test.afterAll(async ({ request }) => {
    await clean(request)
  })

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('lyftr_workout_layout', 'list'))
  })

  test('the second workout shows the first one and starts from it', async ({ page }) => {
    const read = page.waitForResponse('**/exercises/last-sets')
    await page.goto('/')
    await read
    await startFromProgram(page)
    await expectLastTime(page)
  })

  test('with no signal the kept copy still does', async ({ page }) => {
    const read = page.waitForResponse('**/exercises/last-sets')
    await page.goto(`/programs/${programId}`)
    await read
    await expect.poll(() => page.evaluate(() => localStorage.getItem('lyftr_last_sets'))).toContain('185')
    // The read gets no answer from here on, so after a reload only the phone's copy can know.
    await blackholeUntilSignal(page, '**/api/v1/exercises/last-sets')
    await page.reload()
    await page.getByRole('button', { name: 'Start A', exact: true }).click()
    await page.waitForURL('**/workouts/active')
    await expectLastTime(page)
  })
})
