import type { Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { test, expect } from './fixtures'
import { API_BASE } from './config'
import { blackhole } from './faults'
import { trainedBefore } from './seedHelpers'
import { WIDTH_GROUPS, sweepWidths } from './widths'

// Home's layout: the date, the day's name, the week as a rack and one button, with a line each for
// food and body weight. At lg and up on web the lines and the last workout stand in a second column;
// below it is the phone's single column. The account is seeded with one of everything.
const WORKOUT = 'E2E Dashboard Pull'
let planId = 0

test.beforeAll(async ({ request, workerAuth }) => {
  const headers = { Authorization: `Bearer ${workerAuth.token}` }
  // The trend cards wait for the third workout.
  await trainedBefore(request, workerAuth.token)
  const exId = (await (await request.get(`${API_BASE}/exercises?limit=1`, { headers })).json()).data[0].id
  // With a plan, the first card starts its next day.
  const plan = await request.post(`${API_BASE}/programs`, {
    headers,
    data: {
      name: 'E2E Dashboard Plan', notes: '',
      days: [{ order_index: 0, is_rest_day: false, name: 'Pull day', exercises: [{ exercise_id: exId, notes: '', rest_seconds: 90, sets: [{ set_number: 1, target_reps: 8, target_weight: 100 }] }] }],
    },
  })
  expect(plan.ok()).toBeTruthy()
  planId = (await plan.json()).data.id
  const list = await (await request.get(`${API_BASE}/workouts?limit=100`, { headers })).json()
  if ((list.data ?? []).some((w: { name: string }) => w.name === WORKOUT)) return

  for (const daysAgo of [1, 3]) {
    const res = await request.post(`${API_BASE}/workouts`, {
      headers,
      data: {
        name: WORKOUT, duration: 2700,
        started_at: new Date(Date.now() - daysAgo * 86400000).toISOString(),
        exercises: [{ exercise_id: exId, order_index: 0, notes: '', rest_seconds: 90, sets: [
          { set_number: 1, reps: 8, weight: 135 }, { set_number: 2, reps: 8, weight: 145 },
        ] }],
      },
    })
    expect(res.ok()).toBeTruthy()
  }
  for (const daysAgo of [2, 1, 0]) {
    const res = await request.post(`${API_BASE}/weight`, {
      headers, data: { weight: 180 - daysAgo, logged_at: new Date(Date.now() - daysAgo * 86400000).toISOString() },
    })
    expect(res.ok()).toBeTruthy()
  }
  const food = await request.post(`${API_BASE}/food`, {
    headers, data: { name: 'E2E Dashboard Oats', meal: 'breakfast', calories: 600, protein: 40, carbs: 70, fat: 12, logged_at: new Date().toISOString() },
  })
  expect(food.ok()).toBeTruthy()
})

// Other files on this worker read Home's next workout too; the plan is this file's own.
test.afterAll(async ({ request, workerAuth }) => {
  if (planId) await request.delete(`${API_BASE}/programs/${planId}`, { headers: { Authorization: `Bearer ${workerAuth.token}` } })
})

async function openDashboard(page: Page, width: number, height = 900) {
  await page.setViewportSize({ width, height })
  await page.goto('/')
  await expect(page.getByTestId('home-next')).toBeVisible()
  await expect(page.getByText('kcal eaten', { exact: true })).toBeVisible()
  await page.waitForLoadState('networkidle')
}

const boxOf = async (page: Page, id: string) => {
  const b = await page.getByTestId(id).boundingBox()
  if (!b) throw new Error(`no box for ${id}`)
  return b
}

for (const widths of WIDTH_GROUPS) {
  test(`dashboard does not scroll horizontally at ${widths.join('/')}px`, async ({ page }, testInfo) => {
    await openDashboard(page, widths[0])
    await sweepWidths(page, testInfo, 'dashboard', widths)
    for (const width of widths.filter((w) => [390, 768, 1280, 1920].includes(w))) {
      await page.setViewportSize({ width, height: width < 1024 ? 1400 : 900 })
      await page.waitForTimeout(300)
      await testInfo.attach(`dashboard-${width}`, { body: await page.screenshot(), contentType: 'image/png' })
    }
  })
}

test('at 1280 the week and its button are on the left, the figures and the last workout beside them', async ({ page }) => {
  await openDashboard(page, 1280)
  const hero = await boxOf(page, 'home-next')
  const calories = await page.getByText('kcal eaten', { exact: true }).boundingBox()
  const last = await page.getByText('Last workout', { exact: true }).boundingBox()
  expect(calories!.x).toBeGreaterThan(hero.x + hero.width)
  expect(last!.x).toBeGreaterThan(hero.x + hero.width)
  expect(last!.y).toBeGreaterThan(calories!.y)
})

test('at 390 Home is one column, and ends clear of the bar @mobile', async ({ page }) => {
  await openDashboard(page, 390, 844)
  const hero = await boxOf(page, 'home-next')
  const calories = await page.getByText('kcal eaten', { exact: true }).boundingBox()
  expect(calories!.y).toBeGreaterThan(hero.y + hero.height - 1)
  await expect(page.getByText('Last workout', { exact: true })).toHaveCount(0)
  const last = page.getByRole('button', { name: 'Log weight' })
  await last.scrollIntoViewIfNeeded()
  const add = (await last.boundingBox())!
  const bar = (await page.getByRole('navigation', { name: 'Primary' }).boundingBox())!
  expect(add.y + add.height).toBeLessThanOrEqual(bar.y)
})

test('the plus on a line goes where the figure is added', async ({ page }) => {
  await openDashboard(page, 390, 844)
  await page.getByRole('button', { name: 'Log weight' }).click()
  await expect(page.getByRole('dialog', { name: 'Weigh in' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Log food' }).click()
  await expect(page).toHaveURL(/\/nutrition\/log$/)
})

test('keyboard: Tab reaches every control on the wide layout', async ({ page, request, workerAuth }) => {
  // The last workout may be another file's: a worker's account holds what every file on it has made.
  const [last] = (await (await request.get(`${API_BASE}/workouts?limit=1`, { headers: { Authorization: `Bearer ${workerAuth.token}` } })).json()).data as { name: string }[]
  await openDashboard(page, 1280)
  // No Settings avatar here: beside the sidebar its user menu is the one way in (P18).
  const want = ['Log food', 'Log weight', last.name]
  const seen = new Set<string>()
  for (let i = 0; i < 60 && want.some(w => !seen.has(w)); i++) {
    await page.keyboard.press('Tab')
    const label = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null
      return el ? `${el.getAttribute('aria-label') ?? ''}|${el.innerText ?? ''}` : ''
    })
    for (const w of want) if (label.includes(w)) seen.add(w)
  }
  expect([...seen].sort()).toEqual([...want].sort())
})

test('axe: the wide dashboard has no structural violations', async ({ page }) => {
  await openDashboard(page, 1280)
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(' | ')}`)).toEqual([])
  await expect(page.getByRole('main')).toBeVisible()
  await expect(page.getByRole('button', { name: /user menu/ })).toBeVisible()
  await expect(page.getByRole('main').getByRole('button', { name: 'Settings' })).toHaveCount(0)
})

// Cumulative Layout Shift over the load, skeleton to content. Shifts right after input do
// not count (that is the metric's own rule), and nothing is typed here anyway.
for (const width of [390, 1280]) {
  test(`loading the dashboard shifts the layout by less than 0.1 at ${width}px`, async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __cls: number }
      w.__cls = 0
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) {
          if (!e.hadRecentInput) w.__cls += e.value
        }
      }).observe({ type: 'layout-shift', buffered: true })
    })
    await openDashboard(page, width)
    await page.waitForTimeout(1000)
    const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls)
    expect(cls).toBeLessThan(0.1)
  })
}

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  // Reanimated drives the skeleton shimmer from JS, so the check is whether any transform
  // keeps changing (as in motion.spec.ts), here on the wide skeleton.
  test('the wide loading skeleton holds still', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await blackhole(page, '**/api/v1/**')
    await page.goto('/')
    await expect(page.getByRole('main')).toBeVisible()
    await page.waitForTimeout(500)
    const transforms = () => page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('*')).map(el => el.style.transform).filter(Boolean).join('|'))
    const first = await transforms()
    await page.waitForTimeout(400)
    expect(await transforms()).toBe(first)
    expect(await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length)).toBe(0)
  })
})
