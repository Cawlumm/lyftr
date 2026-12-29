import { test, expect } from './fixtures'
import { gateway, revoked, countRequests, corruptStorage } from './faults'
import { API_BASE } from './config'
import { recordCreatedUser } from './userRegistry'
import { finishOnboarding, register } from './onboardingHelpers'

// The #145 doctrine, end to end: silence is not a verdict.
//
// The reporter filmed a workout timer ticking beside five taps on a dead button, and it
// took a full restart to clear. Two halves to the fix, and only one of them is unit
// testable in isolation — that a real browser, holding a real session, does not lose it
// when the network fails is a journey, so it lives here.
//
// Why 502 rather than a black hole: REQUEST_TIMEOUT is 20s by design, which is correct for
// a phone on bad wifi and far too slow for a browser test. The timeout path is pinned in
// client.test.ts; this file pins the branch a user actually meets when the box they own is
// restarting — a reverse proxy answering 502 for a few seconds.
//
// Both tests force the same starting point: a data call 401s, so the client attempts a
// refresh. What the *refresh* answers is the only thing that differs, and it decides
// whether the session survives.
test.describe('A failing request does not end the session', () => {
  test('a 502 from the refresh keeps the user signed in', async ({ page }) => {
    await revoked(page, '**/api/v1/workouts**')
    await gateway(page, '**/api/v1/auth/refresh**')

    await page.goto('/workouts')

    // The session is intact: the signed-in chrome is still rendered and we were not
    // bounced to the login screen. Asserting the nav rather than the URL because a URL
    // assertion passes on the first tick and would not catch a redirect that lands late.
    await expect(page.getByRole('navigation')).toBeVisible()
    expect(page.url()).not.toMatch(/\/(login|welcome)$/)

    const token = await page.evaluate(() => window.localStorage.getItem('access_token'))
    expect(token).toBeTruthy()
  })

  test('a 401 from the refresh signs the user out', async ({ page }) => {
    await revoked(page, '**/api/v1/workouts**')
    await revoked(page, '**/api/v1/auth/refresh**')

    await page.goto('/workouts')

    // The server revoked it — the one answer that may end a session.
    //
    // onAuthFailure calls useAuthStore.logout(), which clears the tokens and flips
    // isAuthenticated; the layout gate then routes to /welcome client-side (no reload).
    // So wait on what the user ends up looking at, then poll the token rather than
    // reading it once - the gate's redirect and the storage clear are separate steps.
    await expect(page.getByRole('link', { name: 'I already have an account' })).toBeVisible()
    expect(page.url()).toContain('/welcome')
    await expect
      .poll(() => page.evaluate(() => window.localStorage.getItem('access_token')))
      .toBeFalsy()
  })

  test('a burst of 401s shares one refresh round-trip', async ({ page }) => {
    // The dashboard fires several calls at once. Before refreshOnce each one raced to
    // rotate the same token, so the winners invalidated the losers and a page that
    // should have recovered signed the user out instead.
    const refreshes = countRequests(page, '/auth/refresh')
    await revoked(page, '**/api/v1/workouts**')
    await revoked(page, '**/api/v1/food**')
    await revoked(page, '**/api/v1/weight**')
    // The refresh answers late, so every request of the burst 401s while it is still out: Home
    // asks in more than one wave, and a wave after a failed refresh rightly asks again.
    await page.route('**/api/v1/auth/refresh**', async (route) => {
      await new Promise((done) => setTimeout(done, 2000))
      await route.fulfill({ status: 502, contentType: 'text/html', body: '<html><body>502 Bad Gateway</body></html>' })
    })

    await page.goto('/')
    await expect(page.getByRole('navigation')).toBeVisible()
    await expect.poll(refreshes).toBe(1)
    await page.waitForTimeout(1500)

    expect(refreshes()).toBe(1)
  })
})

// The Expo app's web build cannot hold a screen wake lock over plain HTTP (navigator.wakeLock
// is undefined outside a secure context), so it says so once per session instead of
// silently letting the screen sleep mid-workout. Playwright's localhost is a secure context,
// so the insecure case is simulated by removing the API before the app boots.
test.describe('Keeping the screen awake during a workout', () => {
  const SESSION = JSON.stringify({ name: 'E2E Keep Awake', started_at: new Date().toISOString(), exercises: [] })

  test('warns when the page cannot hold a wake lock (plain HTTP)', async ({ page }) => {
    await corruptStorage(page, 'lyftr_active_session', SESSION)
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'wakeLock', { value: undefined, configurable: true })
    })
    await page.goto('/')

    const warning = page.getByRole('alert').filter({ hasText: /open lyftr over https/i })
    await expect(warning).toBeVisible()

    await warning.getByRole('button', { name: /dismiss/i }).click()
    await expect(warning).toBeHidden()
  })

  test('stays quiet when the wake lock is available', async ({ page }) => {
    await corruptStorage(page, 'lyftr_active_session', SESSION)
    await page.goto('/')

    await expect(page.getByRole('navigation')).toBeVisible()
    await expect(page.getByRole('alert').filter({ hasText: /open lyftr over https/i })).toHaveCount(0)
  })
})

// Supersets (#227): the group is part of the persisted session, so a reload keeps the link.
test.describe('A grouped session', () => {
  test('survives a reload still linked, as one superset block', async ({ page, request, workerAuth }) => {
    const exercise = (await (await request.get(`${API_BASE}/exercises?limit=1`, { headers: { Authorization: `Bearer ${workerAuth.token}` } })).json()).data[0].id
    const member = (name: string) => ({
      exercise_id: exercise,
      exercise: { id: exercise, name, muscle_group: 'Chest', equipment: 'barbell', category: 'strength', secondary_muscles: [], description: '', image_url: null },
      notes: '', rest_seconds: 60, superset_group: 1,
      sets: [{ set_number: 1, target_reps: 5, target_weight: 100, actual_reps: 5, actual_weight: 100, completed: false }],
    })
    const session = { name: 'E2E Grouped Session', started_at: new Date().toISOString(), exercises: [member('Bench Press'), member('Barbell Row')] }
    await page.addInitScript((s) => {
      if (localStorage.getItem('lyftr_active_session')) return
      localStorage.setItem('lyftr_active_session', JSON.stringify(s))
      localStorage.setItem('lyftr_workout_layout', 'list')
    }, session)

    await page.goto('/workouts/active')
    const block = page.getByRole('group', { name: /^Superset A, 2 exercises/ })
    await expect(block).toBeVisible()
    await expect(block.getByRole('img', { name: 'Straight to Barbell Row, no rest' })).toBeVisible()

    await page.reload()
    await expect(block).toBeVisible()
    await expect(block.getByRole('img', { name: 'Straight to Barbell Row, no rest' })).toBeVisible()
    const groups = await page.evaluate(() => JSON.parse(localStorage.getItem('lyftr_active_session')!).exercises.map((e: { superset_group: number | null }) => e.superset_group))
    expect(groups).toEqual([1, 1])
  })
})

test.describe('A workout in progress belongs to the account that started it', () => {
  // Two throwaway accounts and a signed-out start: signing the worker's account out would
  // revoke the refresh token every later spec on this worker restores.
  test.use({ storageState: { cookies: [], origins: [] } })

  test('is not shown to another account and returns to its owner', async ({ page, request }) => {
    const stamp = `${Date.now()}-${test.info().parallelIndex}`
    const name = `E2E Owned Session ${stamp}`
    const password = 'password123'
    const signUp = async (email: string) => {
      const created = await register(request, email, password)
      expect(created.ok()).toBeTruthy()
      const token: string = (await created.json()).data.token
      recordCreatedUser(token)
      await finishOnboarding(request, token)
      return token
    }
    const owner = `e2e-owner-${stamp}@lyftr.local`
    const other = `e2e-other-${stamp}@lyftr.local`
    const ownerToken = await signUp(owner)
    await signUp(other)

    const exercise = (await (await request.get(`${API_BASE}/exercises?limit=1`, { headers: { Authorization: `Bearer ${ownerToken}` } })).json()).data[0].id
    const session = {
      name,
      client_id: crypto.randomUUID(),
      started_at: new Date(Date.now() - 600000).toISOString(),
      exercises: [{
        exercise_id: exercise,
        exercise: { id: exercise, name: 'Bench Press', muscle_group: 'Chest', equipment: 'barbell', category: 'strength', secondary_muscles: [], description: '', image_url: null },
        notes: '', rest_seconds: 90,
        sets: [{ set_number: 1, target_reps: 8, target_weight: 100, actual_reps: 8, actual_weight: 100, completed: true }],
      }],
    }
    // Seeded once, before the first sign-in: a session with no owner is claimed by whoever signs in.
    await page.addInitScript((s) => {
      if (localStorage.getItem('e2e_owner_seeded')) return
      localStorage.setItem('e2e_owner_seeded', '1')
      localStorage.setItem('lyftr_workout_layout', 'list')
      localStorage.setItem('lyftr_active_session', JSON.stringify(s))
    }, session)

    const signIn = async (email: string) => {
      await page.goto('/login')
      await page.locator('#email').locator('visible=true').fill(email)
      await page.locator('#password').locator('visible=true').fill(password)
      await page.getByRole('button', { name: /sign in/i }).click()
      await expect(page.getByRole('button', { name: /, user menu$/ })).toBeVisible({ timeout: 20000 })
    }
    const signOut = async (confirm: boolean) => {
      await page.getByRole('button', { name: /, user menu$/ }).click()
      await page.getByRole('menuitem', { name: 'Sign out' }).click()
      if (confirm) {
        const sheet = page.getByRole('dialog', { name: 'Sign out?' })
        await expect(sheet).toContainText('stays on this phone')
        await sheet.getByRole('button', { name: 'Sign out', exact: true }).click()
      }
      await expect(page).toHaveURL(/\/welcome$/, { timeout: 20000 })
    }
    const stored = (key: string) => page.evaluate((k) => window.localStorage.getItem(k), key)

    await signIn(owner)
    await expect.poll(async () => JSON.parse((await stored('lyftr_active_session')) ?? '{}').owner?.user_id).toEqual(expect.any(Number))
    await signOut(true)
    expect(await stored('lyftr_active_session'), 'sign-out keeps the workout').toContain(name)

    await signIn(other)
    await expect.poll(() => stored('lyftr_active_session')).toBeNull()
    expect(await stored('lyftr_parked_sessions')).toContain(name)
    await page.goto('/workouts')
    await expect(page.getByRole('button', { name: /, user menu$/ })).toBeVisible()
    await expect(page.getByText(name)).toHaveCount(0)
    await signOut(false)

    await signIn(owner)
    await expect.poll(() => stored('lyftr_active_session')).toContain(name)
    expect(await stored('lyftr_parked_sessions')).toBeNull()
    await page.goto('/workouts/active')
    await expect(page.getByText(name).first()).toBeVisible()
    const back = JSON.parse((await stored('lyftr_active_session'))!)
    expect(back.exercises[0].sets[0].completed).toBe(true)
  })
})
