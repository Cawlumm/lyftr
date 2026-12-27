import type { Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { test, expect } from './fixtures'
import { API_BASE } from './config'
import { WIDTH_GROUPS, sweepWidths } from './widths'

// The list screens' wide layouts (C23). From lg on web History sets a week's workouts two to a
// line, Plan has two columns, and the exercise browser is a grid of up to three; below lg they are
// the phone's single column. A workout and a program are real links. From sm a workout's edit and
// delete are a hover row that keyboard focus also reveals; below it they are on its page. The
// exercise browser keeps its search and filters in the URL.
const W = 'E2E Lists Workout'
const P = 'E2E Lists Program'
const SCREENS = { workouts: '/workouts', programs: '/programs', exercises: '/workouts/exercises' } as const

let workoutIds: number[] = []

test.beforeAll(async ({ request, workerAuth }) => {
  const headers = { Authorization: `Bearer ${workerAuth.token}` }
  const existing = await (await request.get(`${API_BASE}/workouts?limit=100`, { headers })).json()
  workoutIds = (existing.data ?? []).filter((w: { name: string }) => w.name.startsWith(W)).map((w: { id: number }) => w.id)
  if (workoutIds.length < 3) {
    const exId = (await (await request.get(`${API_BASE}/exercises?limit=1`, { headers })).json()).data[0].id
    for (const n of [1, 2, 3]) {
      const res = await request.post(`${API_BASE}/workouts`, {
        headers,
        data: {
          name: `${W} ${n}`, duration: 2400,
          started_at: new Date(Date.now() - n * 86400000).toISOString(),
          exercises: [{ exercise_id: exId, order_index: 0, notes: '', sets: [{ set_number: 1, reps: 5, weight: 100 }] }],
        },
      })
      expect(res.ok()).toBeTruthy()
      workoutIds.push((await res.json()).data.id)
    }
  }
  const programs = await (await request.get(`${API_BASE}/programs?limit=100`, { headers })).json()
  const have = (programs.data ?? []).filter((p: { name: string }) => p.name.startsWith(P)).length
  for (let n = have + 1; n <= 2; n++) {
    const res = await request.post(`${API_BASE}/programs`, { headers, data: { name: `${P} ${n}`, notes: '', days: [] } })
    expect(res.ok()).toBeTruthy()
  }
})

async function open(page: Page, path: string, width: number, height = 900) {
  await page.setViewportSize({ width, height })
  await page.goto(path)
  await expect(page.getByRole('main').or(page.getByRole('heading', { level: 1 })).first()).toBeVisible()
  await page.waitForLoadState('networkidle')
}

// A workout's link says its name, then its day, length and sets.
const bar = (page: Page, name: string) => page.getByRole('link', { name: new RegExp(`^${name},`) })

const boxOf = async (page: Page, name: string) => {
  const b = await bar(page, name).first().boundingBox()
  if (!b) throw new Error(`no box for ${name}`)
  return b
}

for (const [screen, path] of Object.entries(SCREENS)) {
  for (const widths of WIDTH_GROUPS) {
    test(`${screen} does not scroll horizontally at ${widths.join('/')}px`, async ({ page }, testInfo) => {
      await open(page, path, widths[0])
      await sweepWidths(page, testInfo, screen, widths, { shoot: [390, 768, 1280, 1920] })
    })
  }
}

// The first cards in list order, whatever their names: this worker's account also holds rows
// other spec files seeded, so which seeded card lands in which column depends on what ran first.
const cards = (page: Page, base: string) => page.locator(`a[href^="/${base}/"]`).locator('visible=true')
  .evaluateAll((els, b) => els
    .filter((el) => /^\d+$/.test((el.getAttribute('href') ?? '').slice(b.length + 2)))
    .slice(0, 3)
    .map((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } }), base)

test('at 1280 History sets a week two to a line, and Plan lists the other programs as links', async ({ page }) => {
  await open(page, '/workouts', 1280)
  await expect(bar(page, `${W} 3`)).toBeVisible()
  // Three days in a row hold at least two of one week, which share a line.
  await expect.poll(async () => {
    const tops = (await cards(page, 'workouts')).map((c) => Math.round(c.y))
    return new Set(tops).size < tops.length
  }).toBe(true)
  await expect(bar(page, `${W} 1`)).toHaveAttribute('href', `/workouts/${workoutIds[0]}`)

  await open(page, '/programs', 1280)
  await expect(page.getByRole('link', { name: `${P} 2`, exact: true })).toBeVisible()
  expect(await page.getByRole('link', { name: `${P} 1`, exact: true }).getAttribute('href')).toMatch(/^\/programs\/\d+$/)
})

test('at 390 History is one column, with edit and delete on the workout\'s page @mobile', async ({ page }) => {
  await open(page, '/workouts', 390, 844)
  const [a, b] = [await boxOf(page, `${W} 1`), await boxOf(page, `${W} 2`)]
  expect(b.y).toBeGreaterThan(a.y + a.height - 1)
  expect(Math.abs(b.x - a.x)).toBeLessThanOrEqual(1)
  await expect(page.getByRole('button', { name: `Edit ${W} 1` })).toHaveCount(0)
  await bar(page, `${W} 1`).click()
  await expect(page).toHaveURL(new RegExp(`/workouts/${workoutIds[0]}$`))
})

test('a plain click on a card opens the workout through the router', async ({ page }) => {
  await open(page, '/workouts', 1280)
  await bar(page, `${W} 1`).click()
  await expect(page).toHaveURL(new RegExp(`/workouts/${workoutIds[0]}$`))
  await page.goBack()
  await expect(page).toHaveURL(/\/workouts$/)
})

test('hover reveals the card actions, and so does keyboard focus', async ({ page }) => {
  await open(page, '/workouts', 1280)
  const edit = page.getByRole('button', { name: `Edit ${W} 1` })
  const row = edit.locator('..')
  const opacity = () => row.evaluate((el) => getComputedStyle(el).opacity)
  await page.mouse.move(5, 5)
  await expect.poll(opacity).toBe('0')

  await bar(page, `${W} 1`).hover()
  await expect.poll(opacity).toBe('1')
  await page.mouse.move(5, 5)
  await expect.poll(opacity).toBe('0')

  await bar(page, `${W} 1`).focus()
  await page.keyboard.press('Tab')
  await expect(edit).toBeFocused()
  await expect.poll(opacity).toBe('1')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: `Delete ${W} 1` })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('the exercise browser is a two-column grid at 1280 and its rows are links', async ({ page }) => {
  await open(page, '/workouts/exercises', 1280)
  // The whole catalog, not only what this account has trained. Exercises of your own, which other
  // specs leave on this worker's account (every one named Zz), are a group of their own above it.
  await page.getByRole('button', { name: 'All', exact: true }).click()
  const links = page.locator('a[href^="/workouts/exercise/"]').filter({ hasNotText: /Yours,|Zz / }).locator('visible=true')
  await expect(links.first()).toBeVisible()
  const read = () => Promise.all([0, 1, 2].map(async (i) => (await links.nth(i).boundingBox())!))
  // The columns follow the measured width, so the first frame can still be one column.
  await expect.poll(async () => { const b = await read(); return Math.abs(b[0].y - b[1].y) }).toBeLessThanOrEqual(1)
  const boxes = await read()
  expect(boxes[1].x).toBeGreaterThan(boxes[0].x + boxes[0].width - 1)
  expect(boxes[2].y).toBeGreaterThan(boxes[0].y + boxes[0].height - 1)
  expect(Math.abs(boxes[2].x - boxes[0].x)).toBeLessThanOrEqual(1)
})

test('the exercise detail is two columns at 1280', async ({ page }) => {
  await open(page, '/workouts/exercises', 1280)
  await page.locator('a[href^="/workouts/exercise/"]').locator('visible=true').first().click()
  await expect(page).toHaveURL(/\/workouts\/exercise\/\d+/)
  const label = page.getByText('Muscles', { exact: true }).locator('visible=true')
  await expect(label).toBeVisible()
  // The picture and name are the left column; what was done and the muscles stand beside them.
  const muscles = (await label.boundingBox())!
  const name = (await page.getByRole('heading', { level: 1 }).locator('visible=true').boundingBox())!
  expect(name.x).toBeGreaterThan(240)
  expect(muscles.x).toBeGreaterThan(name.x + 300)
})

test.describe('exercise browser URL', () => {
  test('search and filters are written to the URL and survive a reload', async ({ page }) => {
    await open(page, '/workouts', 1280)
    await page.getByRole('button', { name: 'Exercises', exact: true }).filter({ visible: true }).click()
    await expect(page).toHaveURL(/\/workouts\/exercises/)
    const search = page.getByPlaceholder('Search exercises…').locator('visible=true')
    await search.fill('curl')
    await expect(page).toHaveURL(/[?&]q=curl/)

    await page.goto('/workouts/exercises?q=curl&muscle=biceps')
    await expect(page.getByRole('button', { name: 'Remove filter: Biceps' })).toBeVisible()
    await page.reload()
    await expect(page.getByPlaceholder('Search exercises…').locator('visible=true')).toHaveValue('curl')
    await expect(page.getByRole('button', { name: 'Remove filter: Biceps' })).toBeVisible()

    await page.getByRole('button', { name: 'Remove filter: Biceps' }).click()
    await expect(page).not.toHaveURL(/muscle=/)
    await expect(page).toHaveURL(/[?&]q=curl/)
  })

  test('filter changes replace the history entry, so Back returns to the workouts list', async ({ page }) => {
    await open(page, '/workouts', 1280)
    await page.getByRole('button', { name: 'Exercises', exact: true }).filter({ visible: true }).click()
    const search = page.getByPlaceholder('Search exercises…').locator('visible=true')
    await search.fill('row')
    await expect(page).toHaveURL(/[?&]q=row/)
    await search.fill('rows')
    await expect(page).toHaveURL(/[?&]q=rows/)
    await page.goBack()
    await expect(page).toHaveURL(/\/workouts$/)
  })

  test('Back from an exercise restores the search', async ({ page }) => {
    await open(page, '/workouts/exercises?q=curl', 1280)
    await page.locator('a[href^="/workouts/exercise/"]').locator('visible=true').first().click()
    await expect(page).toHaveURL(/\/workouts\/exercise\/\d+/)
    await page.goBack()
    await expect(page).toHaveURL(/[?&]q=curl/)
    await expect(page.getByPlaceholder('Search exercises…').locator('visible=true')).toHaveValue('curl')
  })
})

for (const [screen, path] of Object.entries(SCREENS)) {
  test(`axe: the wide ${screen} screen has no structural violations`, async ({ page }) => {
    // Rows still fading in have partial opacity, which axe measures as low contrast.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page, path, 1280)
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
    expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(' | ')}`)).toEqual([])
  })
}

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('the card actions appear without a transition', async ({ page }) => {
    await open(page, '/workouts', 1280)
    const row = page.getByRole('button', { name: `Edit ${W} 1` }).locator('..')
    expect(await row.evaluate((el) => getComputedStyle(el).transitionDuration)).toBe('0s')
    await bar(page, `${W} 1`).hover()
    expect(await row.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
  })
})
