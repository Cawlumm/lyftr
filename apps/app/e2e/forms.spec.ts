import type { Locator, Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { test, expect } from './fixtures'
import { API_BASE } from './config'
import { cleanupSeed } from './seedHelpers'
import { WIDTH_GROUPS, sweepWidths } from './widths'

// The workout and program detail and form screens on wide web (C29). Each is a centred
// max-w-2xl column. From lg the workout form puts name, date and duration on one row, the
// form actions size to their labels at the right, and the program's days wrap instead of
// scrolling sideways. Exercise cards on the details are real links. Below lg, and on
// native, every screen is the phone's single column.
const WORKOUT = 'E2E Forms Workout'
const PROGRAM = 'E2E Forms Program'
const SIDEBAR = 240
const MAX_W_2XL = 672
// A finished workout and a program stand in two columns from lg.
const MAX_W_6XL = 1152
const TWO_COLUMNS = ['workout-detail', 'program-detail']

let workoutId: number
let programId: number
let token: string

const ours = (w: { name: string }) => w.name === WORKOUT

test.beforeAll(async ({ request, workerAuth }) => {
  token = workerAuth.token
  const headers = { Authorization: `Bearer ${token}` }
  await cleanupSeed(request, token, `${API_BASE}/workouts?limit=1000`, `${API_BASE}/workouts`, ours)
  await cleanupSeed(request, token, `${API_BASE}/programs`, `${API_BASE}/programs`, (p) => p.name === PROGRAM)
  const exercises = (await (await request.get(`${API_BASE}/exercises?limit=2`, { headers })).json()).data
  const sets = [{ set_number: 1, reps: 8, weight: 135 }, { set_number: 2, reps: 8, weight: 135 }]
  const w = await request.post(`${API_BASE}/workouts`, {
    headers,
    data: {
      name: WORKOUT, duration: 3600, started_at: new Date().toISOString(),
      exercises: exercises.map((e: { id: number }, i: number) => ({ exercise_id: e.id, order_index: i, notes: '', rest_seconds: 90, sets })),
    },
  })
  expect(w.ok()).toBeTruthy()
  workoutId = (await w.json()).data.id
  // Eight days, more than fit one row of the 2xl column, so the wide strip has to wrap.
  const days = Array.from({ length: 8 }, (_, i) => ({
    order_index: i, is_rest_day: i === 7, name: `Day ${i + 1}`,
    exercises: i === 7 ? [] : [{ exercise_id: exercises[0].id, notes: '', rest_seconds: 90, sets: [{ set_number: 1, target_reps: 5, target_weight: 100 }] }],
  }))
  const p = await request.post(`${API_BASE}/programs`, { headers, data: { name: PROGRAM, notes: '', days } })
  expect(p.ok()).toBeTruthy()
  programId = (await p.json()).data.id
})

test.afterAll(async ({ request }) => {
  await cleanupSeed(request, token, `${API_BASE}/workouts?limit=1000`, `${API_BASE}/workouts`, ours)
  await cleanupSeed(request, token, `${API_BASE}/programs`, `${API_BASE}/programs`, (p) => p.name === PROGRAM)
})

const screens = () => [
  ['workout-new', '/workouts/new'],
  ['workout-detail', `/workouts/${workoutId}`],
  ['workout-start', '/workouts/start'],
  ['program-new', '/programs/new'],
  ['program-detail', `/programs/${programId}`],
] as const

async function open(page: Page, path: string, width: number, height = 800) {
  await page.setViewportSize({ width, height })
  await page.goto(path)
  await expect(main(page)).toBeVisible()
  await page.waitForLoadState('networkidle')
}

// expo-router keeps earlier stack screens mounted but hidden, so only the visible one counts.
const main = (page: Page) => page.getByRole('main').locator('visible=true')
const box = async (l: Locator) => (await l.boundingBox())!
const isFocused = (l: Locator) => l.evaluate(el => el === document.activeElement)

async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab')
    if (await isFocused(target)) return
  }
  throw new Error('Tab never reached the target')
}

for (const widths of WIDTH_GROUPS) {
  test(`detail and form screens do not scroll horizontally at ${widths.join('/')}px`, async ({ page }, testInfo) => {
    for (const [name, path] of screens()) {
      await open(page, path, widths[0])
      await sweepWidths(page, testInfo, name, widths, { shoot: [390, 1280, 1920], height: 800 })
    }
  })
}

test('at 1280 every screen is a centred column: the two-column ones within max-w-6xl, the rest within max-w-2xl', async ({ page }) => {
  const centre = SIDEBAR + (1280 - SIDEBAR) / 2
  for (const [name, path] of screens()) {
    await open(page, path, 1280)
    const b = await box(main(page))
    expect(b.width, name).toBeLessThanOrEqual(TWO_COLUMNS.includes(name) ? MAX_W_6XL : MAX_W_2XL)
    expect(Math.abs(b.x + b.width / 2 - centre), name).toBeLessThanOrEqual(2)
  }
})

test('at 1280 every day of a program has its column, and a press picks it', async ({ page }) => {
  await open(page, `/programs/${programId}`, 1280)
  const days = page.getByRole('button', { name: /^Day \d, (?!day options)/ }).locator('visible=true')
  await expect(days).toHaveCount(8)
  await days.nth(2).click()
  await expect(days.nth(2)).toHaveAttribute('aria-pressed', 'true')
  await expect(days.nth(0)).toHaveAttribute('aria-pressed', 'false')
})

test('exercises on both details are links to the exercise', async ({ page }) => {
  for (const [path, base] of [[`/workouts/${workoutId}`, '/workouts'], [`/programs/${programId}`, '/programs']] as const) {
    await open(page, path, 1280)
    const cards = main(page).locator(`a[href^="${base}/exercise/"]`)
    expect(await cards.count(), path).toBeGreaterThan(0)
    await expect(cards.first()).toHaveAttribute('aria-label', /\S/)
  }
  await open(page, `/workouts/${workoutId}`, 1280)
  const card = main(page).locator('a[href^="/workouts/exercise/"]').first()
  const href = (await card.getAttribute('href'))!
  await card.click()
  await expect(page).toHaveURL(href)
  await page.goBack()
  await expect(page).toHaveURL(`/workouts/${workoutId}`)
})

test('keyboard only: log a past workout from the planned day', async ({ page, request }) => {
  await open(page, '/workouts/new', 1280)
  const planned = page.getByRole('button', { name: /, as planned$/ }).locator('visible=true').first()
  await tabTo(page, planned)
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/workouts\/\d+$/)
  await request.delete(`${API_BASE}/workouts/${page.url().split('/').pop()}`, { headers: { Authorization: `Bearer ${token}` } })
})

for (const [name, width] of [
  ['workout-new', 1280], ['workout-new', 390], ['workout-detail', 1280],
  ['workout-start', 1280], ['program-new', 1280], ['program-detail', 1280],
] as const) {
  test(`axe: ${name} at ${width} has no structural violations`, async ({ page }) => {
    await open(page, screens().find(([n]) => n === name)![1], width)
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
    expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(' | ')}`)).toEqual([])
  })
}
