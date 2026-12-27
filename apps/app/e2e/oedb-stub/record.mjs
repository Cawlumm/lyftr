// Regenerates catalog.json, the fixture server.mjs serves, from open-exercise-db's published
// catalog on GitHub Pages. Run it by hand, rarely — when the catalog's shape changes or a spec
// needs an exercise the fixture lacks — never from CI: the e2e stack must not depend on, or
// load, a service outside it.
//
//   node apps/app/e2e/oedb-stub/record.mjs > /tmp/catalog.json && mv /tmp/catalog.json apps/app/e2e/oedb-stub/catalog.json
//
// Reads the manifest and one file per locale. It prints the fixture to stdout rather than
// writing the file itself, so a failed run leaves the committed fixture untouched.
import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'

const BASE = 'https://cawlumm.github.io/open-exercise-db/v1'
const UA = 'lyftr/dev (+https://github.com/Cawlumm/lyftr)'

async function get(path) {
  const res = await fetch(`${BASE}/${path}`, { headers: { 'User-Agent': UA, Accept: 'application/json' } })
  if (!res.ok) throw new Error(`${path}: http ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

const manifest = JSON.parse(await get('manifest.json'))
const files = {}
for (const l of manifest.locales) {
  const body = await get(l.file)
  if (createHash('sha256').update(body).digest('hex') !== l.sha256) throw new Error(`${l.file}: sha256 mismatch`)
  files[l.code] = JSON.parse(body).exercises
}
const all = files.en

// What the specs search or filter for (grep apps/app/e2e for `fill(` on a search box and for
// `?q=`), plus the first few of every muscle group, so a spec that picks one exercise per
// group (a11y.spec.ts) still finds every group.
const TERMS = ['bench press', 'squat', 'deadlift', 'curl', 'row', 'press']
// The floor moves the starter plan is built from, by slug (backend/stores/starter_templates.go).
// "No equipment", and skipping every question, build from these alone.
const FLOOR = [
  'bodyweight-squat', 'butt-lift-bridge', 'incline-push-up', 'pushups', 'superman',
  'bodyweight-walking-lunge', 'plank', 'mountain-climbers',
]
const PER_GROUP = 3
const PER_TERM = 4
const picked = new Map()
const pick = (e) => picked.size < 100 && picked.set(e.id, e)
all.filter((e) => FLOOR.includes(e.slug)).forEach(pick)
for (const group of [...new Set(all.map((e) => e.muscle_group))]) {
  all.filter((e) => e.muscle_group === group).slice(0, PER_GROUP).forEach(pick)
}
for (const term of TERMS) {
  all.filter((e) => e.translation.name.toLowerCase().includes(term)).slice(0, PER_TERM).forEach(pick)
}
// exercises.spec.ts filters q=press, muscle=chest, equipment=barbell.
all.filter((e) => /press/i.test(e.translation.name) && e.muscle_group === 'chest' && e.equipment === 'barbell')
  .slice(0, PER_TERM).forEach(pick)
// server.mjs writes every image URL itself, against the stub's own origin.
const exercises = all.filter((e) => picked.has(e.id))
  .map((e) => ({ ...e, images: e.images.map((img) => ({ ...img, url: '', variants: (img.variants ?? []).map((v) => ({ ...v, url: '' })) })) }))

const locales = manifest.locales.map((l) => l.code)
const translations = {}
for (const locale of locales.filter((l) => l !== 'en')) {
  translations[locale] = Object.fromEntries(files[locale].filter((e) => picked.has(e.id)).map((e) => [e.id, e.translation]))
}

process.stdout.write(JSON.stringify({ locales, exercises, translations }, null, 1) + '\n')
console.error(`${exercises.length} exercises, locales ${locales.join(', ')}`)
