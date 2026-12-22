import { type APIRequestContext } from '@playwright/test'
import { API_BASE } from './config'

// Idempotent seeding helper. Deletes every item at `listUrl` matching `match`
// before the caller (re)creates its seed rows, so seeding produces exactly one
// set no matter how many times a `beforeAll` runs. That matters because a
// describe whose `beforeAll` seeds data runs once PER PROJECT (chromium +
// mobile), and at workers:1 both projects share one worker user — so without
// this, a tagged spec would double-seed and tests would hit duplicate rows.
//
// Targeted (exact match on the caller's own seed identifiers), not a broad
// "wipe everything" — so it can't clobber unrelated data. Serial deletes:
// SQLite is a single writer.
export async function cleanupSeed(
  request: APIRequestContext,
  token: string,
  listUrl: string,
  deleteBase: string,
  match: (item: any) => boolean,
): Promise<void> {
  const headers = { Authorization: `Bearer ${token}` }
  const res = await request.get(listUrl, { headers })
  const body = await res.json().catch(() => ({}))
  for (const item of (body.data ?? []).filter(match)) {
    await request.delete(`${deleteBase}/${item.id}`, { headers })
  }
}

// The account has trained before. Three finished workouts is where Home starts to show its trends,
// and any at all keeps a finish from being the account's first, which opens a screen of its own.
// Empty and three weeks old, so they add nothing to a chart, a record or this week. Left on the
// account: another file on the same worker finds the same three.
export async function trainedBefore(request: APIRequestContext, token: string): Promise<void> {
  const headers = { Authorization: `Bearer ${token}` }
  const list = await (await request.get(`${API_BASE}/workouts?limit=100`, { headers })).json()
  const have = new Set((list.data ?? []).map((w: { name: string }) => w.name))
  for (const i of [1, 2, 3]) {
    const name = `E2E Trained Before ${i}`
    if (have.has(name)) continue
    const res = await request.post(`${API_BASE}/workouts`, {
      headers,
      data: { name, duration: 1800, started_at: new Date(Date.now() - (20 + i) * 86400000).toISOString(), exercises: [] },
    })
    if (!res.ok()) throw new Error(`could not seed "${name}" (${res.status()}): ${await res.text()}`)
  }
}
