import { test, expect } from '@playwright/test'

// These run logged-out, so override the shared authenticated storage state.
test.use({ storageState: { cookies: [], origins: [] } })

// Web's own origin is its server: it never offers Lyftr Cloud, so there is no radio to pick.
test('web offers no cloud choice', async ({ page }) => {
  for (const route of ['/login', '/register']) {
    await page.goto(route)
    await expect(page.getByRole('button', { name: 'Server settings' }).filter({ visible: true })).toBeVisible()
    await expect(page.getByRole('radio')).toHaveCount(0)
  }
})
