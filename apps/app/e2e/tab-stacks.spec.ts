import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { API_BASE as API } from './config'
import { cleanupSeed } from './seedHelpers'

// The cross-tab rule (src/lib/tabStacks.ts, issue #301) as a phone user meets it on the web:
// a link from Home into the Workouts tab opens the workout as that tab's whole stack, so Back
// returns to Home, and the Workouts tab afterwards shows its list, never the stranded detail.
// A tab's own stack survives a switch (HIG); re-tapping the active tab pops it to its root.
const WORKOUT = 'E2E Tab Stacks Workout'

let workoutId: number
let token: string

const nav = (page: Page) => page.getByRole('navigation', { name: 'Primary' })
const tab = (page: Page, name: string) => nav(page).getByRole('tab', { name, exact: true })
const main = (page: Page) => page.getByRole('main')
const path = (page: Page) => new URL(page.url()).pathname
const atPath = (p: string | RegExp) => (u: URL | string) =>
  typeof p === 'string' ? new URL(u).pathname === p : p.test(new URL(u).pathname)

// The detail's own Back button. It says "Back": it can be reached from Home, the list or a link.
const detailBack = (page: Page) => main(page).getByRole('button', { name: 'Back', exact: true })
const listCard = (page: Page) => main(page).getByRole('link', { name: new RegExp(WORKOUT) })

async function openHomeCard(page: Page) {
  // The card's own label: the workout's name also appears in the charts' accessible data lists.
  await main(page).getByText('Last workout', { exact: true }).click()
  await expect(page).toHaveURL(atPath(`/workouts/${workoutId}`))
  await expect(detailBack(page)).toBeVisible()
}

async function expectWorkoutsList(page: Page) {
  await expect(page).toHaveURL(atPath('/workouts'))
  await expect(listCard(page)).toBeVisible()
  await expect(detailBack(page)).toHaveCount(0)
}

test.describe('Tab stacks', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test.beforeAll(async ({ request, workerAuth }) => {
    token = workerAuth.token
    const headers = { Authorization: `Bearer ${token}` }
    await cleanupSeed(request, token, `${API}/workouts?limit=100`, `${API}/workouts`, w => w.name === WORKOUT)
    const exerciseId = (await (await request.get(`${API}/exercises?limit=1`, { headers })).json()).data[0].id
    const res = await request.post(`${API}/workouts`, {
      headers,
      data: {
        name: WORKOUT, duration: 2700, started_at: new Date().toISOString(),
        exercises: [{ exercise_id: exerciseId, order_index: 0, notes: '', sets: [{ set_number: 1, reps: 10, weight: 135 }] }],
      },
    })
    const body = await res.json()
    if (!body.data?.id) throw new Error(`Failed to seed "${WORKOUT}": ${JSON.stringify(body)}`)
    workoutId = body.data.id
  })

  test.afterAll(async ({ request }) => {
    await cleanupSeed(request, token, `${API}/workouts?limit=100`, `${API}/workouts`, w => w.name === WORKOUT)
  })

  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await expect(tab(page, 'Workouts')).toBeVisible()
  })

  test('Home card, Back to Home, then the Workouts tab shows the list', async ({ page }) => {
    await openHomeCard(page)
    await detailBack(page).click()
    await expect(page).toHaveURL(atPath('/'))
    await expect(page.getByText('Last workout', { exact: true }).first()).toBeVisible()

    await tab(page, 'Workouts').click()
    await expectWorkoutsList(page)
  })

  test('with the Workouts stack already open, Back from the card still lands on Home', async ({ page }) => {
    await tab(page, 'Workouts').click()
    await expectWorkoutsList(page)
    await tab(page, 'Home').click()
    await expect(page).toHaveURL(atPath('/'))

    await openHomeCard(page)
    await detailBack(page).click()
    await expect(page).toHaveURL(atPath('/'))
    await expect(page.getByText('Last workout', { exact: true }).first()).toBeVisible()
    expect(path(page)).not.toBe('/workouts')

    await tab(page, 'Workouts').click()
    await expectWorkoutsList(page)
  })

  test('re-tapping the Workouts tab on the linked detail goes to the list', async ({ page }) => {
    await openHomeCard(page)
    await tab(page, 'Workouts').click()
    await expectWorkoutsList(page)
  })

  test('browser Back from the linked detail returns to Home, and Workouts then shows the list', async ({ page }) => {
    await openHomeCard(page)
    await page.goBack()
    await expect(page).toHaveURL(atPath('/'))
    await expect(page.getByText('Last workout', { exact: true }).first()).toBeVisible()

    await tab(page, 'Workouts').click()
    await expectWorkoutsList(page)
  })

  test("a tab's own stack is kept across a switch, and a re-tap pops it to the list", async ({ page }) => {
    await tab(page, 'Workouts').click()
    await expectWorkoutsList(page)
    await listCard(page).click()
    await expect(page).toHaveURL(atPath(`/workouts/${workoutId}`))
    await expect(detailBack(page)).toBeVisible()

    await tab(page, 'Home').click()
    await expect(page).toHaveURL(atPath('/'))
    await tab(page, 'Workouts').click()
    await expect(page).toHaveURL(atPath(`/workouts/${workoutId}`))
    await expect(detailBack(page)).toBeVisible()

    await tab(page, 'Workouts').click()
    await expectWorkoutsList(page)
  })
})
