import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { API_BASE as API } from './config'
import { cleanupSeed } from './seedHelpers'

// The cross-tab rule (src/lib/tabStacks.ts, issue #301) as a phone user meets it on the web:
// a link from Home into Train opens the workout as its folder's whole stack, so Back returns to
// Home, and Train afterwards shows a list, never the stranded detail. A stack survives a switch
// (HIG); re-tapping the lit button goes back to Train's first page, the plan.
const WORKOUT = 'E2E Tab Stacks Workout'

let workoutId: number
let token: string

const nav = (page: Page) => page.getByRole('navigation', { name: 'Primary' })
const tab = (page: Page, name: string) => nav(page).getByRole('link', { name, exact: true })
const part = (page: Page, name: string) => main(page).getByRole('button', { name, exact: true }).filter({ visible: true })
const main = (page: Page) => page.getByRole('main')
const path = (page: Page) => new URL(page.url()).pathname
const atPath = (p: string | RegExp) => (u: URL | string) =>
  typeof p === 'string' ? new URL(u).pathname === p : p.test(new URL(u).pathname)

// The detail's own Back button. It says "Back": it can be reached from Home, the list or a link.
const detailBack = (page: Page) => main(page).getByRole('button', { name: 'Back', exact: true })
const listCard = (page: Page) => main(page).getByRole('link', { name: new RegExp(WORKOUT) })

// Home's one link into a workout: today's peg on the rack.
const peg = (page: Page) => main(page).getByRole('link', { name: /^Today, trained/ })

async function openHomeCard(page: Page) {
  await peg(page).click()
  await expect(page).toHaveURL(atPath(`/workouts/${workoutId}`))
  await expect(detailBack(page)).toBeVisible()
}

async function openHistory(page: Page) {
  await tab(page, 'Train').click()
  await expect(page).toHaveURL(atPath('/programs'))
  await part(page, 'History').click()
  await expectWorkoutsList(page)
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
    await expect(tab(page, 'Train')).toBeVisible()
  })

  test('a day on the rack, Back to Home, then Train shows the list', async ({ page }) => {
    await openHomeCard(page)
    await detailBack(page).click()
    await expect(page).toHaveURL(atPath('/'))
    await expect(peg(page)).toBeVisible()

    await tab(page, 'Train').click()
    await expectWorkoutsList(page)
  })

  test('with the list already open, Back from the rack still lands on Home', async ({ page }) => {
    await openHistory(page)
    await tab(page, 'Home').click()
    await expect(page).toHaveURL(atPath('/'))

    await openHomeCard(page)
    await detailBack(page).click()
    await expect(page).toHaveURL(atPath('/'))
    await expect(peg(page)).toBeVisible()
    expect(path(page)).not.toBe('/workouts')

    await tab(page, 'Train').click()
    await expectWorkoutsList(page)
  })

  test('re-tapping Train on the linked detail goes to the plan, and History to the list', async ({ page }) => {
    await openHomeCard(page)
    await tab(page, 'Train').click()
    await expect(page).toHaveURL(atPath('/programs'))
    await part(page, 'History').click()
    await expectWorkoutsList(page)
  })

  test('browser Back from the linked detail returns to Home, and Train then shows the list', async ({ page }) => {
    await openHomeCard(page)
    await page.goBack()
    await expect(page).toHaveURL(atPath('/'))
    await expect(peg(page)).toBeVisible()

    await tab(page, 'Train').click()
    await expectWorkoutsList(page)
  })

  test("a folder's own stack is kept across a switch, and a re-tap pops it", async ({ page }) => {
    await openHistory(page)
    await listCard(page).click()
    await expect(page).toHaveURL(atPath(`/workouts/${workoutId}`))
    await expect(detailBack(page)).toBeVisible()

    await tab(page, 'Home').click()
    await expect(page).toHaveURL(atPath('/'))
    await tab(page, 'Train').click()
    await expect(page).toHaveURL(atPath(`/workouts/${workoutId}`))
    await expect(detailBack(page)).toBeVisible()

    await tab(page, 'Train').click()
    await expect(page).toHaveURL(atPath('/programs'))
    await part(page, 'History').click()
    await expectWorkoutsList(page)
  })

  // Old addresses and the switch: every part keeps its own, and the bar follows.
  test('each part has its address, and lights its button', async ({ page }) => {
    for (const [path_, button] of [['/programs', 'Train'], ['/workouts', 'Train'], ['/workouts/exercises', 'Train'], ['/progress', 'Progress'], ['/weight', 'Progress']] as const) {
      await page.goto(path_)
      await expect(tab(page, button)).toHaveAttribute('aria-current', 'page')
    }
    await part(page, 'Training').click()
    await expect(page).toHaveURL(atPath('/progress'))
    await part(page, 'Body weight').click()
    await expect(page).toHaveURL(atPath('/weight'))
    await page.goBack()
    await expect(page).toHaveURL(atPath('/progress'))
    await tab(page, 'Train').click()
    await part(page, 'Exercises').click()
    await expect(page).toHaveURL(atPath('/workouts/exercises'))
    await part(page, 'History').click()
    await expectWorkoutsList(page)
  })
})
