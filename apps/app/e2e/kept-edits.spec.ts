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

  signal = true
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText(/Not sent yet/)).toHaveCount(0)
  expect((await (await request.get(`${API}/programs/${id}`, { headers })).json()).data.name).toBe(RENAMED)
  await page.reload()
  await expect(page.getByRole('button', { name: `Rename ${RENAMED}` })).toBeVisible()
  expect(writes).toEqual(['PATCH'])

  await request.delete(`${API}/programs/${id}`, { headers })
})
