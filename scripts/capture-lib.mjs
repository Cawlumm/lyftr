// Shared by capture-screenshots.mjs and capture-video.mjs: the viewports both record at, the
// demo sign-in, and the small preparation that gives the demo account a week worth showing.
//
// Both scripts write to the account they sign in to, so they only run against a server that
// says it is a demo (`demo_mode`). Point them at a throwaway one: an empty database started
// with DEMO_MODE=true.
//
// No picture of the exercise catalogue may appear in what they record (their rights are not
// settled): every request that leaves the stack under test is blocked, and the database should
// hold no picture addresses either. After the first start:
//   sqlite3 <db> "UPDATE exercises SET image_url='', image_url_end=''"
// then restart the server with OEDB_CATALOG_URLS=off so a sync does not put them back.

export const VIEWPORTS = {
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.25 },
}

// The demo account keeps Honolulu time (backend/seed/demo_data.go).
const ZONE = 'Pacific/Honolulu'

export function createApi(base) {
  return async function api(path, { token, method = 'GET', body } = {}) {
    const res = await fetch(`${base}/api/v1/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: body && JSON.stringify(body),
    })
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`)
    return res.status === 204 ? undefined : (await res.json()).data
  }
}

/** Signs in to the demo, names the account and leaves today's workout still to do. */
export async function prepareDemo(api, { email, password }) {
  const info = await api('info')
  if (!info.demo_mode) throw new Error('This server is not a demo (DEMO_MODE is off): these scripts write to the account')
  const { token } = await api('auth/login', { method: 'POST', body: { email, password } })
  await api('settings', { token, method: 'PUT', body: { display_name: 'Alex', days_per_week: 5 } })
  // The seed puts a finished workout on today. Moved back a day, today's is still to do.
  const hst = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(date)
  const [latest] = await api('workouts?limit=1', { token })
  if (latest && hst(new Date(latest.started_at)) === hst(new Date())) {
    const started = new Date(new Date(latest.started_at).getTime() - 24 * 3600 * 1000)
    await api(`workouts/${latest.id}`, { token, method: 'PATCH', body: { started_at: started.toISOString(), tz_offset_minutes: -600 } })
  }
  const [program] = await api('programs', { token })
  return { token, program }
}

/** A signed-in page in a fresh context. Nothing outside `base` can load. */
export async function newSignedInPage(browser, { base, form, theme = 'light' }) {
  const ctx = await browser.newContext({ ...VIEWPORTS[form], locale: 'en-US', timezoneId: ZONE, colorScheme: theme })
  await ctx.route((url) => url.protocol.startsWith('http') && url.origin !== new URL(base).origin, (route) => route.abort())
  // The app's own setting, which starts dark and does not follow the system until asked.
  await ctx.addInitScript((t) => localStorage.setItem('theme', t), theme)
  const page = await ctx.newPage()
  const problems = []
  page.on('pageerror', (e) => problems.push(String(e)))
  await page.goto(`${base}/login`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /Try demo account/ }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'))
  await page.waitForLoadState('networkidle')
  return { ctx, page, problems }
}

/** The year-review banner is Home's, and would push the week off a phone screen. */
export async function hideBanner(page) {
  // It arrives with the year's numbers, after the rest of the page; there is none below the
  // minimum of workouts.
  const hide = page.getByRole('button', { name: 'Hide', exact: true })
  if (await hide.waitFor({ timeout: 5000 }).then(() => true, () => false)) await hide.click()
}

/** The button that moves a running workout on: a set, the next exercise, or the end. */
export const workoutStep = (page) => page.getByRole('button', { name: /^(Set \d+ done|Run done|Start set \d+|Finish workout)/ }).last()

/** The workout's length is read from the clock. Recording one takes seconds, so move the clock on. */
export const ageWorkout = (page, minutes = 48) => page.evaluate((ms) => {
  const now = Date.now.bind(Date)
  Date.now = () => now() + ms
}, minutes * 60_000)
