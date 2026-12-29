import type { Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { test, expect } from './fixtures'
import { API_BASE } from './config'
import { cleanupSeed } from './seedHelpers'
import { blackhole } from './faults'
import { WIDTH_GROUPS, sweepWidths } from './widths'
import { daysAgo, localDay, localNoon } from './days'

// The weight screens on wide web. From lg the number, the trend and the figures are on the left
// and every weigh-in on the right; below it is the phone's single column, with the button pinned
// above the tabs. A row opens in a sheet, and /weight/:id opens the same sheet over the list.
const NOTE = 'E2E Weight layout'
// More than one page (20), so the wide history has to page in on scroll.
const COUNT = 26

const dayAgo = (n: number) => ({ day: localDay(daysAgo(n)), noon: localNoon(daysAgo(n)) })

test.beforeAll(async ({ request, workerAuth }) => {
  const headers = { Authorization: `Bearer ${workerAuth.token}` }
  // The page asks for today's number only while there is none, and another file on this worker
  // (Home's, for one) may have left a weigh-in for today.
  await cleanupSeed(request, workerAuth.token, `${API_BASE}/weight?limit=1000`, `${API_BASE}/weight`,
    (l: { logged_on: string }) => l.logged_on >= dayAgo(0).day)
  const logs = await (await request.get(`${API_BASE}/weight?limit=1000`, { headers })).json()
  const have = (logs.data ?? []).filter((l: { notes?: string }) => l.notes === NOTE).length
  for (let n = have; n < COUNT; n++) {
    const { day, noon } = dayAgo(n + 1)
    const res = await request.post(`${API_BASE}/weight`, {
      headers,
      data: { weight: 180 - (n % 5), notes: NOTE, logged_at: noon, logged_on: day },
    })
    expect(res.ok()).toBeTruthy()
  }
})

// More than a page of rows: left behind, a row that weight.spec.ts removes is replaced by the next page's.
test.afterAll(async ({ request, workerAuth }) => {
  await cleanupSeed(request, workerAuth.token, `${API_BASE}/weight?limit=1000`, `${API_BASE}/weight`,
    (l: { notes?: string }) => l.notes === NOTE)
})

async function open(page: Page, path: string, width: number, height = 800) {
  await page.setViewportSize({ width, height })
  await page.goto(path)
  await expect(page.getByRole('main')).toBeVisible()
  await page.waitForLoadState('networkidle')
}

const rows = (page: Page) => page.getByTestId('weight-row').locator('visible=true')
const hill = (page: Page) => page.getByTestId('weight-hill').locator('visible=true')
const number = (page: Page) => page.getByRole('button', { name: /Type it$/ }).locator('visible=true')
const every = (page: Page) => page.getByText('Every weigh-in', { exact: true }).locator('visible=true')
const box = async (l: ReturnType<Page['locator']>) => (await l.boundingBox())!

let token: string
async function firstEntryPath(page: Page) {
  const res = await page.request.get(`${API_BASE}/weight?limit=1`, { headers: { Authorization: `Bearer ${token}` } })
  return `/weight/${(await res.json()).data[0].id}`
}
test.beforeAll(({ workerAuth }) => { token = workerAuth.token })

for (const widths of WIDTH_GROUPS) {
  test(`list and detail do not scroll horizontally at ${widths.join('/')}px`, async ({ page }, testInfo) => {
    const detail = await firstEntryPath(page)
    for (const [screen, path] of [['list', '/weight'], ['detail', detail]] as const) {
      await open(page, path, widths[0])
      await sweepWidths(page, testInfo, screen, widths, { shoot: [390, 1280, 1920], height: 800 })
    }
  })
}

for (const width of [1024, 1280, 1920]) {
  test(`at ${width} the number and trend are on the left and every weigh-in on the right`, async ({ page }) => {
    await open(page, '/weight', width, width === 1920 ? 1080 : 800)
    const chart = await box(hill(page))
    const said = await box(number(page))
    const list = await box(rows(page).first())
    expect(said.y).toBeLessThan(chart.y)
    expect(list.x).toBeGreaterThan(chart.x + 300)
    expect((await box(every(page))).x).toBeGreaterThan(chart.x + 300)
  })
}

test('at 1280 the history pages in as it scrolls', async ({ page }) => {
  await open(page, '/weight', 1280, 900)
  await expect(rows(page)).toHaveCount(20)
  await rows(page).first().hover()
  await expect.poll(async () => {
    await page.mouse.wheel(0, 2000)
    return rows(page).count()
  }).toBeGreaterThan(20)
})

test('a window tall enough for the first page still pages in the rest', async ({ page }) => {
  await open(page, '/weight', 1280, 2800)
  await expect.poll(() => rows(page).count()).toBeGreaterThan(20)
})

test('at 390 it is one column: number, trend, then every weigh-in, the button above the tabs @mobile', async ({ page }) => {
  await open(page, '/weight', 390, 844)
  const said = await box(number(page))
  const chart = await box(hill(page))
  expect(said.y).toBeLessThan(chart.y)
  const log = await box(page.getByRole('button', { name: /^Log [\d.]+ lb$/ }))
  expect(log.y + log.height).toBeLessThanOrEqual(844 - 40)
})

test('keyboard: a row opens its sheet, and Escape gives focus back to it', async ({ page }) => {
  await open(page, '/weight', 1280)
  const first = rows(page).first()
  await first.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(first).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(rows(page).nth(1)).toBeFocused()
})

test('a link to a weigh-in opens it as a dialog over the list, and Escape closes it', async ({ page }) => {
  await open(page, await firstEntryPath(page), 1280)
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(every(page)).toBeVisible()
  // Wide web shows it centred in the window, not pinned to the bottom edge.
  const bin = dialog.getByRole('button', { name: /^Remove / })
  await expect(bin).toBeVisible()
  const at = await box(bin)
  expect(at.y).toBeLessThan(700)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(/\/weight$/)
})

