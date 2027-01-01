import { test, expect } from './fixtures'
import { API_BASE as API } from './config'
import { cleanupSeed } from './seedHelpers'

// Ports web/e2e/programs.spec.ts one test to one test. Differences from the Vite app:
//  - queries are by role and accessible name;
//  - program cards are links whose Start, Edit and Delete buttons appear on hover or focus at
//    this project's desktop width, so the delete test hovers the card and does not branch on
//    a kebab.
const SEED_PROGRAM_NAME = 'Seeded Test Program'
const SEED_SEARCH_PROGRAM_NAME = 'ZZZ E2E SearchTarget Program'
const SUPERSET_PROGRAM_NAME = 'E2E Superset Program'
// Plan offers its search from this many programs on.
const SEARCH_FROM = 9
const FILLER_NAME = 'E2E Filler Program'

let programId: number
let authToken: string

const ours = (p: { name: string }) =>
  p.name === SEED_PROGRAM_NAME || p.name === SEED_SEARCH_PROGRAM_NAME || p.name.startsWith(FILLER_NAME) || p.name === SUPERSET_PROGRAM_NAME

test.describe('Programs', () => {
  test.beforeAll(async ({ request, workerAuth }) => {
    authToken = workerAuth.token
    const headers = { Authorization: `Bearer ${authToken}` }

    // Idempotent seed: clear our own names (serial: SQLite is a single writer), then create
    // exactly one of each.
    await cleanupSeed(request, authToken, `${API}/programs`, `${API}/programs`, ours)

    const createProgram = async (name: string, notes: string): Promise<number> => {
      const r = await request.post(`${API}/programs`, { headers, data: { name, notes, days: [] } })
      const rb = await r.json()
      if (!rb.data?.id) throw new Error(`Failed to create seed program "${name}": ${JSON.stringify(rb)}`)
      return rb.data.id
    }
    programId = await createProgram(SEED_PROGRAM_NAME, 'Created by E2E seed')
    await createProgram(SEED_SEARCH_PROGRAM_NAME, 'Created by E2E seed for search')
    for (let i = 2; i < SEARCH_FROM; i++) await createProgram(`${FILLER_NAME} ${i}`, '')
  })

  test.afterAll(async ({ request }) => {
    await cleanupSeed(request, authToken, `${API}/programs`, `${API}/programs`, ours)
  })

  test.beforeEach(async ({ page }) => {
    await page.goto('/programs')
  })

  test('page loads and shows programs or empty state', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Train', exact: true })).toBeVisible()
    await expect(
      page.getByRole('link', { name: SEED_PROGRAM_NAME, exact: true }).or(page.getByText(/no programs|create your first/i)),
    ).toBeVisible()
  })

  test('a new empty program opens on itself', async ({ page, request }) => {
    await page.goto('/programs/new')
    await page.getByRole('button', { name: /^Start empty/ }).click()
    await expect(page).toHaveURL(/\/programs\/\d+$/)
    await expect(page.getByRole('button', { name: /^Rename Program / })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Add an exercise' })).toBeVisible()
    await request.delete(`${API}/programs/${page.url().split('/').pop()}`, { headers: { Authorization: `Bearer ${authToken}` } })
  })

  test('search filters program list', async ({ page }) => {
    await expect(page.getByText(SEED_SEARCH_PROGRAM_NAME).first()).toBeVisible({ timeout: 5000 })
    await page.getByPlaceholder(/search programs/i).fill('SearchTarget')
    await expect(page.getByText(SEED_SEARCH_PROGRAM_NAME).first()).toBeVisible()
    // toHaveCount(0) auto-retries until fully filtered out.
    await expect(page.getByText(SEED_PROGRAM_NAME)).toHaveCount(0)
  })

  test('clearing search restores full list', async ({ page }) => {
    const searchInput = page.getByPlaceholder(/search programs/i)
    await searchInput.fill('SearchTarget')
    await expect(page.getByText(SEED_SEARCH_PROGRAM_NAME).first()).toBeVisible()
    await searchInput.fill('')
    await expect(page.getByText(SEED_PROGRAM_NAME).first()).toBeVisible()
    await expect(page.getByText(SEED_SEARCH_PROGRAM_NAME).first()).toBeVisible()
  })

  test('search input stays focused while typing', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Train', exact: true })).toBeVisible()
    const searchInput = page.getByPlaceholder(/search programs/i)
    await searchInput.click()
    await searchInput.pressSequentially('Se')
    await expect(searchInput).toBeFocused()
    await expect(searchInput).toHaveValue('Se')
  })

  test('program detail page loads', async ({ page }) => {
    await page.goto(`/programs/${programId}`)
    await expect(page.getByText(SEED_PROGRAM_NAME).first()).toBeVisible()
  })

  test('a program card opens its detail', async ({ page }) => {
    await page.getByRole('link', { name: SEED_PROGRAM_NAME, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/programs/${programId}$`))
  })

  test('start on a program with no workout days opens its detail', async ({ page }) => {
    await page.getByRole('link', { name: SEED_PROGRAM_NAME, exact: true }).hover()
    await page.getByRole('button', { name: `Start ${SEED_PROGRAM_NAME}` }).click()
    await expect(page).toHaveURL(new RegExp(`/programs/${programId}$`))
  })

  // Supersets (#227): link in the editor, save, and the link is what a reload, the detail
  // page and a started workout all see.
  test('a superset linked in the editor is saved, shown after reload, and kept when the workout starts', async ({ page, request }) => {
    const headers = { Authorization: `Bearer ${authToken}` }
    const ids: number[] = (await (await request.get(`${API}/exercises?limit=2`, { headers })).json()).data.map((e: { id: number }) => e.id)
    expect(ids).toHaveLength(2)
    const sets = [{ set_number: 1, target_reps: 8, target_weight: 100 }]
    const created = await request.post(`${API}/programs`, {
      headers,
      data: {
        name: SUPERSET_PROGRAM_NAME, notes: '',
        days: [{ order_index: 0, is_rest_day: false, name: 'Upper', exercises: ids.map((id) => ({ exercise_id: id, notes: '', rest_seconds: 60, sets })) }],
      },
    })
    const id = (await created.json()).data.id
    const groups = async () => (await (await request.get(`${API}/programs/${id}`, { headers })).json()).data.days[0].exercises
      .map((e: { superset_group: number | null }) => e.superset_group)
    expect(await groups()).toEqual([null, null])

    await page.goto(`/programs/${id}`)
    await page.getByRole('button', { name: /^Change (?!this week)/ }).first().click()
    await page.getByRole('button', { name: /^Superset with / }).click()
    await expect.poll(async () => (await groups()).every((g: number | null) => g !== null)).toBe(true)
    const saved = await groups()
    expect(saved[0]).toBe(saved[1])

    await page.reload()
    await expect(page.getByRole('group', { name: /^Superset A, 2 exercises/ })).toBeVisible()
    await page.getByRole('button', { name: 'Start Upper' }).click()
    await expect.poll(() => page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('lyftr_active_session') ?? 'null')
      return s ? s.exercises.map((e: { superset_group: number | null }) => e.superset_group !== null) : null
    })).toEqual([true, true])
    const started = await page.evaluate(() => JSON.parse(localStorage.getItem('lyftr_active_session')!).exercises.map((e: { superset_group: number }) => e.superset_group))
    expect(started[1]).toBe(started[0])
  })

  test('delete program shows confirm and cancels', async ({ page }) => {
    await expect(page.getByText(SEED_PROGRAM_NAME)).toBeVisible({ timeout: 5000 })
    await page.getByRole('link', { name: SEED_PROGRAM_NAME, exact: true }).hover()
    await page.getByRole('button', { name: `Delete ${SEED_PROGRAM_NAME}` }).click()
    const dialog = page.getByRole('dialog', { name: 'Delete program?' })
    await expect(dialog).toBeVisible({ timeout: 5000 })
    await dialog.getByRole('button', { name: /cancel/i }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByRole('link', { name: SEED_PROGRAM_NAME, exact: true })).toBeVisible()
  })

  test('the old edit address leads to the program, which is changed where it is read', async ({ page }) => {
    await page.goto(`/programs/${programId}/edit`)
    await expect(page).toHaveURL(new RegExp(`/programs/${programId}$`))
    await expect(page.getByRole('button', { name: `Rename ${SEED_PROGRAM_NAME}` })).toBeVisible()
  })
})
