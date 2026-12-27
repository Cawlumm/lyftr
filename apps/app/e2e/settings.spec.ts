import { test, expect } from './fixtures'

// Ports web/e2e/settings.spec.ts. Authenticated spec: the worker's storage state comes
// from fixtures.ts, since Settings is only reachable when logged in.
//
// #17: Settings embeds an editable API server field. Differences from the Vite page:
//  - Settings has one line naming the server, which opens its own page with the field and its
//    Test & save button, with no "Server settings" disclosure (that is the sign-in screens' ServerRow);
//  - the field is labelled "Server URL", and the blank state reads "Default backend".
// The editor's own validation / connect behaviour is covered by auth.spec.ts on the
// sign-in screen, so it is not re-tested here.

test('Settings exposes an editable API server: change persists and resets in-app (#17)', async ({ page }) => {
  await page.goto('/settings')
  await page.locator('a[href="/settings/server"]').click()
  await expect(page.getByRole('heading', { name: 'Server', exact: true })).toBeVisible()

  const field = page.getByRole('textbox', { name: 'Server URL' })
  await expect(field).toBeVisible()

  // A change made in-app takes effect (127.0.0.1:9 is a valid absolute URL).
  await field.fill('http://127.0.0.1:9')
  await page.getByRole('button', { name: /test & save/i }).click()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('server_url'))).toBe('http://127.0.0.1:9')

  // Reset to blank recovers from a bad URL without signing out — the point of #17.
  await field.fill('')
  await page.getByRole('button', { name: /test & save/i }).click()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('server_url'))).toBeNull()
  await expect(page.getByText('Default backend').locator('visible=true').first()).toBeVisible()
})

// A server that accepts the connection and never answers (a wrong address on a gym's wifi) used to
// hold Settings on a full-screen spinner for the whole request timeout, hiding the one field that
// repoints the app. The server field is device-side, so it must be there while the fetch is pending.
test('Settings shows the server field while the settings request is still pending', async ({ page }) => {
  await page.route('**/api/v1/settings', () => new Promise(() => {}))
  await page.goto('/settings')
  await page.locator('a[href="/settings/server"]').click()
  await expect(page.getByRole('textbox', { name: 'Server URL' })).toBeVisible()
  await expect(page.getByRole('button', { name: /test & save/i })).toBeVisible()
})
