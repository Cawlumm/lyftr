import { randomUUID } from 'crypto'
import { expect, test, type APIRequestContext, type APIResponse, type Page } from '@playwright/test'
import { API_BASE } from './config'
import { recordCreatedUser } from './userRegistry'

// A brand-new account is gated onto /onboarding until settings.onboarded_at is set; existing and
// demo accounts are not. Everything that makes an account and then expects the app (Home, tabs)
// goes through here, so the gate has one answer in the suite. Only onboarding.spec.ts and the
// route walks that exist to look at /onboarding use a not-yet-onboarded account.
export const isOnboarding = (u: URL | string) => new URL(u).pathname === '/onboarding'
export const isHome = (u: URL | string) => new URL(u).pathname === '/'

// Ends onboarding on the server, for a spec that is about something else. It answers "experienced": a new lifter's first workouts look different (one exercise at a time, the
// how-to open), and how many workouts a worker's account holds depends on which files ran before.
// The new lifter's screens are walked by first-workout.spec.ts on accounts of its own.
export async function finishOnboarding(request: APIRequestContext, token: string): Promise<void> {
  const res = await request.put(`${API_BASE}/settings`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { experience: 'experienced', onboarding_done: true },
  })
  if (!res.ok()) throw new Error(`could not finish onboarding (${res.status()}): ${await res.text()}`)
}

// For a page that has just registered through the UI: wait for the gate to send it to
// /onboarding, finish onboarding on the server, then load Home. Returns the account's token.
export async function skipOnboarding(page: Page): Promise<string | null> {
  // The gate redirects client-side (no navigation, so no 'load' for waitForURL to wait on), and it
  // can already have happened; poll the URL instead of waiting for an event that may have passed.
  await expect.poll(() => isOnboarding(page.url()), { timeout: 45_000 }).toBe(true)
  const token = await page.evaluate(() => localStorage.getItem('access_token'))
  if (!token) throw new Error('registered, but no access_token in localStorage')
  await finishOnboarding(page.request, token)
  await page.goto('/')
  // The address is already "/" before the gate has decided anything, and the copy this page kept
  // still says "not onboarded" until the read lands. Wait for that, or a saved storage state would
  // send every later spec to onboarding first.
  await expect.poll(() => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('lyftr_settings_copy') ?? '{}') as Record<string, { settings?: { onboarded_at?: string | null } }>)
    .some((c) => !!c.settings?.onboarded_at)), { timeout: 30_000 }).toBe(true)
  await expect(page.getByRole('navigation').first()).toBeVisible({ timeout: 30_000 })
  expect(isHome(page.url())).toBe(true)
  return token
}

// The server lets one address register 10 accounts at once and then 10 a minute, and every worker here
// is one address. A 429 says how long to wait; the time spent waiting is not the test's.
// setTimeout sets the limit of whatever is running, but `info.timeout` is always the test's: in a hook
// or a worker fixture it never shows what an earlier wait added. So the waits are summed here, on top
// of `own`, the time the caller had to begin with.
const LIMIT_TRIES = 12
function limitWaiter(own = test.info().timeout) {
  let waited = 0
  return async (retryAfter: string | undefined): Promise<void> => {
    const ms = (Number(retryAfter) || 6) * 1000 + Math.floor(Math.random() * 500)
    waited += ms
    test.info().setTimeout(own + waited)
    await new Promise((r) => setTimeout(r, ms))
  }
}

/** POST /auth/register, waiting its turn when the server asks for that. */
export async function register(request: APIRequestContext, email: string, password: string): Promise<APIResponse> {
  const waitOutLimit = limitWaiter()
  for (let i = 1; ; i++) {
    const res = await request.post(`${API_BASE}/auth/register`, { data: { email, password } })
    if (res.status() !== 429 || i === LIMIT_TRIES) return res
    await waitOutLimit(res.headers()['retry-after'])
  }
}

/** The same through the form: presses the button, and again after the wait when the server asks for one.
 *  A fixture with a timeout of its own passes it as `own`. */
export async function submitRegister(page: Page, press: () => Promise<void>, own?: number): Promise<void> {
  const waitOutLimit = limitWaiter(own)
  for (let i = 1; ; i++) {
    const answer = page.waitForResponse((r) => r.url().endsWith('/auth/register') && r.request().method() === 'POST')
    await press()
    const res = await answer
    if (res.status() !== 429 || i === LIMIT_TRIES) return
    await waitOutLimit(res.headers()['retry-after'])
  }
}

export type FreshUser = {
  token: string
  email: string
  password: string
  state: { access_token: string; refresh_token: string; user: unknown }
}

// An account made through the API, left at the start of onboarding. Recorded for globalTeardown.
export async function registerFreshUser(request: APIRequestContext, label = 'onb'): Promise<FreshUser> {
  const email = `e2e-${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@lyftr.local`
  const password = 'password123'
  const res = await register(request, email, password)
  if (!res.ok()) throw new Error(`register failed (${res.status()}): ${await res.text()}`)
  const auth = (await res.json()).data
  recordCreatedUser(auth.token)
  return {
    token: auth.token, email, password,
    state: { access_token: auth.token, refresh_token: auth.refresh_token, user: auth.user },
  }
}

// Onboarding as a new lifter leaves it, through the API: three days a week, nothing but a floor, and
// the starter plan those answers build. Home then offers the first workout.
export async function startNewLifter(request: APIRequestContext, token: string): Promise<void> {
  const headers = { Authorization: `Bearer ${token}` }
  const answers = { goal: 'build_muscle', days_per_week: 3, experience: 'new', equipment: ['body-only'] }
  const plan = await request.post(`${API_BASE}/programs/starter`, { headers, data: { client_id: randomUUID(), ...answers } })
  if (!plan.ok()) throw new Error(`no starter plan (${plan.status()}): ${await plan.text()}`)
  const res = await request.put(`${API_BASE}/settings`, { headers, data: { ...answers, onboarding_done: true } })
  if (!res.ok()) throw new Error(`could not finish onboarding (${res.status()}): ${await res.text()}`)
}

// Signs the page in as `user` before its first load, the same three keys the app writes itself.
// Pair with test.use({ storageState: { cookies: [], origins: [] } }) so the worker's account is not also loaded.
export async function signInAs(page: Page, user: FreshUser): Promise<void> {
  await page.addInitScript((s) => {
    localStorage.setItem('access_token', s.access_token)
    localStorage.setItem('refresh_token', s.refresh_token)
    localStorage.setItem('user', JSON.stringify(s.user))
  }, user.state)
}
