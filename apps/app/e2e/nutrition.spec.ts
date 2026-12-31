import type { Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { test, expect } from './fixtures'
import { API_BASE } from './config'
import { blackhole } from './faults'
import { mealRow, openMeal } from './foodHelpers'
import { WIDTH_GROUPS, sweepWidths } from './widths'
import { localDay, localNoon } from './days'

// The food day and adding food across widths. From lg the day's figure is on the left and its
// meals on the right; below lg it is the phone's single column. Adding keeps a centred narrow
// column. The barcode scanner (expo-camera) loads only when Scan is pressed.
const PREFIX = 'E2E Nutrition'
const COUNT = 14
const WIDTHS = [320, 390, 768, 1024, 1280, 1920]

const pad = (n: number) => String(n).padStart(2, '0')
const today = localDay()
const todayNoon = localNoon()

test.beforeAll(async ({ request, workerAuth }) => {
  const headers = { Authorization: `Bearer ${workerAuth.token}` }
  const logs = await (await request.get(`${API_BASE}/food?date=${today}`, { headers })).json()
  const have = (logs.data ?? []).filter((l: { name: string }) => l.name.startsWith(PREFIX)).length
  const meals = ['breakfast', 'lunch', 'dinner', 'snacks']
  for (let n = have + 1; n <= COUNT; n++) {
    const res = await request.post(`${API_BASE}/food`, {
      headers,
      data: {
        name: `${PREFIX} ${pad(n)}`, meal: meals[n % 4], calories: 150, protein: 10, carbs: 15, fat: 5,
        logged_at: todayNoon, logged_on: today,
      },
    })
    expect(res.ok()).toBeTruthy()
  }
})

async function open(page: Page, path: string, width: number, height = 800) {
  await page.setViewportSize({ width, height })
  await page.goto(path)
  await expect(page.getByRole('main')).toBeVisible()
  await page.waitForLoadState('networkidle')
}

const firstRow = (page: Page) => mealRow(page, 'breakfast')
const figure = (page: Page) => page.getByTestId('day-figure').locator('visible=true')
const pickDate = (page: Page) => page.getByLabel('Pick date').locator('visible=true')
const noHorizontalScroll = (page: Page) => page.evaluate(() =>
  document.documentElement.scrollWidth <= document.documentElement.clientWidth)

for (const [screen, path] of [['diary', '/nutrition'], ['log', '/nutrition/log']] as const) {
  for (const widths of WIDTH_GROUPS) {
    test(`${screen} does not scroll horizontally at ${widths.join('/')}px`, async ({ page }, testInfo) => {
      await open(page, path, widths[0])
      await sweepWidths(page, testInfo, screen, widths, { shoot: [390, 1280, 1920], height: 800 })
    })
  }
}

test('over time does not scroll horizontally at any width', async ({ page }) => {
  for (const width of WIDTHS) {
    await open(page, '/nutrition/trends', width)
    await expect(page.getByRole('heading', { name: /kcal a day|Nothing written down/ })).toBeVisible()
    expect(await noHorizontalScroll(page), `at ${width}`).toBe(true)
  }
})

test('at 1280 the figures are on the left and the entries beside them', async ({ page }) => {
  await open(page, '/nutrition', 1280)
  const first = (await firstRow(page).boundingBox())!
  const left = (await figure(page).boundingBox())!
  expect(first.x).toBeGreaterThan(left.x + left.width)
})

test('at 390 the figures sit above the entries in one column @mobile', async ({ page }) => {
  await open(page, '/nutrition', 390, 844)
  const left = (await figure(page).boundingBox())!
  const first = (await firstRow(page).boundingBox())!
  expect(first.y).toBeGreaterThan(left.y)
})

test('the log flow is a centred narrow column at 1280', async ({ page }) => {
  await open(page, '/nutrition/log', 1280)
  const main = (await page.getByRole('main').boundingBox())!
  expect(main.width).toBeLessThanOrEqual(576)
  const sidebar = 240
  const centre = sidebar + (1280 - sidebar) / 2
  expect(Math.abs(main.x + main.width / 2 - centre)).toBeLessThanOrEqual(2)
})

test('an entry opens its sheet and Escape closes it', async ({ page }) => {
  await open(page, '/nutrition', 1280)
  await openMeal(page, 'breakfast')
  await page.getByTestId('food-entry').locator('visible=true').first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('the search field carries enterkeyhint and autocomplete', async ({ page }) => {
  await open(page, '/nutrition/log', 1280)
  const search = page.getByPlaceholder('Food, brand or calories').locator('visible=true')
  await expect(search).toHaveAttribute('enterkeyhint', 'search')
  await expect(search).toHaveAttribute('autocomplete', 'off')
})

test('keyboard: change the day with the arrows and the date field', async ({ page }) => {
  await open(page, '/nutrition', 1280)
  const prev = page.getByRole('button', { name: 'Previous day' })
  const next = page.getByRole('button', { name: 'Next day' })
  const title = page.getByRole('heading', { level: 1 })
  await expect(next).toBeDisabled()
  await expect(title).toHaveText('Today')
  await prev.focus()
  await page.keyboard.press('Enter')
  await expect(title).toHaveText('Yesterday')
  await next.focus()
  await page.keyboard.press('Enter')
  await expect(title).toHaveText('Today')
  // The date field itself: arrow keys step the focused segment. The year, last in en-US: a month back
  // from the 31st is often no day at all, and the field then says nothing.
  await pickDate(page).focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowDown')
  await expect(title).not.toHaveText('Today')
})

test('the scanner is fetched only when Scan is pressed', async ({ page }) => {
  const chunks: string[] = []
  page.on('request', (r) => { if (/\/BarcodeScanner-[^/]+\.js$/.test(r.url())) chunks.push(r.url()) })
  await open(page, '/nutrition/log', 1280)
  expect(chunks).toEqual([])
  await page.getByRole('button', { name: 'Scan barcode' }).click()
  await expect.poll(() => chunks.length).toBe(1)
  await page.getByRole('button', { name: 'Close scanner' }).click()
  await expect(page.getByPlaceholder('Food, brand or calories').locator('visible=true')).toBeVisible()
})

for (const [name, path, width, trends] of [
  ['diary 1280', '/nutrition', 1280, false],
  ['trends 1280', '/nutrition/trends', 1280, true],
  ['diary 390', '/nutrition', 390, false],
  ['log 1280', '/nutrition/log', 1280, false],
] as const) {
  test(`axe: the ${name} screen has no structural violations`, async ({ page }) => {
    await open(page, path, width)
    if (trends) {
      await expect(page.getByRole('heading', { name: /kcal a day|Nothing written down/ })).toBeVisible()
    }
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
    expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(' | ')}`)).toEqual([])
  })
}

for (const width of [390, 1280]) {
  test(`loading the diary shifts the layout by less than 0.1 at ${width}px`, async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __cls: number }
      w.__cls = 0
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) {
          if (!e.hadRecentInput) w.__cls += e.value
        }
      }).observe({ type: 'layout-shift', buffered: true })
    })
    await open(page, '/nutrition', width)
    await expect(firstRow(page)).toBeVisible()
    await page.waitForTimeout(1000)
    expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls)).toBeLessThan(0.1)
  })
}

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('the loading skeleton holds still', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await blackhole(page, '**/api/v1/food**')
    await page.goto('/nutrition')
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
