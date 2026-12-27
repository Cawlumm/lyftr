import { test, expect } from '@playwright/test'

// The signed-out front door: '/' resolves to /welcome, which is the anchor of the auth stack,
// so /login and /register sit on top of it and Back returns to it. Runs logged out.
test.use({ storageState: { cookies: [], origins: [] } })

test.describe('welcome', () => {
  test('signed-out / lands on /welcome with one h1 and a main landmark', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL(/\/welcome$/)
    await expect(page.getByRole('main')).toBeVisible()
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  })

  test('Get started goes to register', async ({ page }) => {
    await page.goto('/welcome')
    await page.getByRole('link', { name: 'Get started' }).click()
    await expect(page).toHaveURL(/\/register$/)
    await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible()
  })

  test('I already have an account goes to sign in, and Back returns to welcome', async ({ page }) => {
    await page.goto('/welcome')
    await page.getByRole('link', { name: 'I already have an account' }).click()
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(/\/welcome$/)
    await expect(page.getByRole('link', { name: 'Get started' })).toBeVisible()
  })

  test('a deep link to /login shows the form', async ({ page }) => {
    await page.goto('/login')
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible()
    await expect(page.getByLabel('Password', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  })
})

test.describe('server settings fold', () => {
  for (const route of ['/login', '/register']) {
    test(`${route}: the server field is hidden until Server settings is opened`, async ({ page }) => {
      await page.goto(route)
      const toggle = page.getByRole('button', { name: 'Server settings' })
      const field = page.getByPlaceholder('https://your-server.example.com')
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await expect(field).toHaveCount(0)
      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-expanded', 'true')
      await expect(field).toBeVisible()
      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await expect(field).toHaveCount(0)
    })
  }
})
