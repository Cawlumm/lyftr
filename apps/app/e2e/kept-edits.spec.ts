import { test, expect } from './fixtures'
import { API_BASE as API } from './config'
import { cleanupSeed } from './seedHelpers'

// A change made with no signal is kept on the device through a reload and reaches the server once.
const NAME = 'E2E Kept Edits'
const RENAMED = 'E2E Kept Edits renamed'
const ours = (p: { name: string }) => p.name === NAME || p.name === RENAMED

test('changes made without signal survive a reload and reach the server once', async ({ page, request, workerAuth }) => {
  const headers = { Authorization: `Bearer ${workerAuth.token}` }
  await cleanupSeed(request, workerAuth.token, `${API}/programs`, `${API}/programs`, ours)
  const made = await request.post(`${API}/programs`, { headers, data: { name: NAME, notes: '', days: [{ order_index: 0, is_rest_day: false, name: 'Push', exercises: [] }] } })
  const id = (await made.json()).data.id

  // No write gets through; what is read still does, as the page itself has to load.
  let signal = false
  const writes: string[] = []
  await page.route('**/api/v1/programs/**', async (route) => {
    const method = route.request().method()
    if (method === 'GET') return route.continue()
    if (!signal) return route.abort('internetdisconnected')
    writes.push(method)
    return route.continue()
  })

  await page.goto(`/programs/${id}`)
  await page.getByRole('button', { name: `Rename ${NAME}` }).click()
  await page.getByRole('textbox', { name: 'Program name' }).fill(RENAMED)
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByText(/Not sent yet/)).toBeVisible()

  await page.reload()
  await expect(page.getByRole('button', { name: `Rename ${RENAMED}` })).toBeVisible()
  expect((await (await request.get(`${API}/programs/${id}`, { headers })).json()).data.name).toBe(NAME)

  const answered = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith(`/programs/${id}`) && r.request().method() === 'PATCH')
  signal = true
  // Any answer from the server also sends what waits, so the button may be gone before the press.
  await page.getByRole('button', { name: 'Try again' }).click({ timeout: 2000 }).catch(() => {})
  await answered
  // The banner goes as the change leaves; it is off the phone only once the answer is taken.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lyftr_edit_queue'))).toBeNull()
  await expect(page.getByText(/Not sent yet/)).toHaveCount(0)
  expect((await (await request.get(`${API}/programs/${id}`, { headers })).json()).data.name).toBe(RENAMED)
  await page.reload()
  await expect(page.getByRole('button', { name: `Rename ${RENAMED}` })).toBeVisible()
  expect(writes).toEqual(['PATCH'])

  await request.delete(`${API}/programs/${id}`, { headers })
})

test('without signal, what adds says it needs signal and changes nothing', async ({ page, request, workerAuth }) => {
  const headers = { Authorization: `Bearer ${workerAuth.token}` }
  await cleanupSeed(request, workerAuth.token, `${API}/programs`, `${API}/programs`, ours)
  const made = await request.post(`${API}/programs`, { headers, data: { name: NAME, notes: '', days: [{ order_index: 0, is_rest_day: false, name: 'Push', exercises: [] }] } })
  const id = (await made.json()).data.id

  await page.goto(`/programs/${id}`)
  await expect(page.getByRole('button', { name: `Rename ${NAME}` })).toBeVisible()
  await page.route('**/api/v1/**', (route) => route.abort('internetdisconnected'))
  await page.getByRole('button', { name: 'Program options' }).click()
  await page.getByRole('menuitem', { name: 'Add a day' }).or(page.getByRole('button', { name: 'Add a day' })).click()
  await page.getByRole('menuitem', { name: 'Rest day' }).or(page.getByRole('button', { name: 'Rest day' })).click()
  await expect(page.getByText('That needs signal. Nothing was changed.')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Rest, / })).toHaveCount(0)

  await page.unroute('**/api/v1/**')
  await page.reload()
  await expect(page.getByRole('button', { name: `Rename ${NAME}` })).toBeVisible()
  expect((await (await request.get(`${API}/programs/${id}`, { headers })).json()).data.days).toHaveLength(1)
  await request.delete(`${API}/programs/${id}`, { headers })
})

// The everyday way round: with signal, what was added can be changed as soon as it is there.
test('an exercise added and weighted at once, and a day copied and changed, stand after a reload', async ({ page, request, workerAuth }) => {
  const headers = { Authorization: `Bearer ${workerAuth.token}` }
  await cleanupSeed(request, workerAuth.token, `${API}/programs`, `${API}/programs`, ours)
  const made = await request.post(`${API}/programs`, { headers, data: { name: NAME, notes: '', days: [{ order_index: 0, is_rest_day: false, name: 'Push', exercises: [] }] } })
  const id = (await made.json()).data.id
  const days = async () => (await (await request.get(`${API}/programs/${id}`, { headers })).json()).data.days
  const heavier = async () => {
    await page.getByRole('button', { name: /^Change (?!this week)/ }).first().click()
    const sheet = page.getByRole('dialog')
    await sheet.getByRole('button', { name: 'Increase weight' }).click()
    await sheet.getByRole('button', { name: 'Done' }).click()
    await expect(sheet).toBeHidden()
  }

  await page.goto(`/programs/${id}`)
  await page.getByRole('button', { name: 'Add an exercise' }).click()
  await page.getByPlaceholder(/search exercises/i).fill('bench press')
  await page.getByRole('button', { name: /^(?!Create a custom exercise|How to,).*bench press/i }).first().click()
  await heavier()
  await expect.poll(async () => (await days())[0].exercises[0]?.sets.every((s: { target_weight: number }) => s.target_weight > 0)).toBe(true)
  const weight = (await days())[0].exercises[0].sets[0].target_weight
  await page.reload()
  await expect(page.getByText(/3 × 10 · /)).toBeVisible()

  await page.getByRole('button', { name: 'Push, day options' }).click()
  await page.getByRole('menuitem', { name: 'Copy this day' }).or(page.getByRole('button', { name: 'Copy this day' })).click()
  await expect.poll(async () => (await days()).length).toBe(2)
  // The copy is the page's own once it is there.
  await expect(page.getByText('Saving…')).toHaveCount(0)
  await heavier()
  await expect.poll(async () => (await days())[1].exercises[0].sets[0].target_weight).toBeGreaterThan(weight)
  expect((await days())[0].exercises[0].sets[0].target_weight).toBe(weight)
  await page.reload()
  await expect(page.getByRole('button', { name: `Rename ${NAME}` })).toBeVisible()

  await request.delete(`${API}/programs/${id}`, { headers })
})
