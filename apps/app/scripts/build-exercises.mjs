// Writes assets/exercises.json, the exercise list the phone carries, from the catalogue snapshot the
// server syncs from (backend/oedb/snapshot.go). No steps, no pictures, no image ids: see the guard in
// src/phone/exerciseList.test.ts.
//
//   node scripts/build-exercises.mjs                 the published snapshot
//   OEDB_CATALOG_URLS=https://…/v1 node scripts/…    a mirror, as the server takes it (first URL)
//
// A number is given once, in exercise-numbers.json, and never changes: every workout on a phone names
// its exercises by the lasting id, but the screens of one run name them by number. An exercise the
// snapshot no longer lists stays in the list, hidden, so history still reads.
import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { readOptional } from './readOptional.mjs'

const OUT = fileURLToPath(new URL('../assets/exercises.json', import.meta.url))
const NUMBERS = fileURLToPath(new URL('./exercise-numbers.json', import.meta.url))
const BASE = (process.env.OEDB_CATALOG_URLS?.split(',')[0] || 'https://cawlumm.github.io/open-exercise-db/v1').trim().replace(/\/+$/, '')

// Own numbers start at 100000 (store.ts), so the bundled ones stay below it.
const FIRST_OWN_NUMBER = 100000

// Names that are somebody's trademark, by slug. The ids stay.
const RENAMED = {
  'bosu-ball-cable-crunch-with-side-bends': { en: 'Half-Ball Cable Crunch With Side Bends', es: 'Crunch en polea sobre media bola con flexiones laterales' },
  'stairmaster': { en: 'Stair Climber', es: 'Máquina de escaleras' },
  'prowler-sprint': { en: 'Sled Sprint', es: 'Sprint con trineo' },
  'battling-ropes': { en: 'Rope Waves', es: 'Ondas con cuerdas' },
}

// The server's rule (shared/src/phone/trackingDefault.ts, which the list is tested against).
const trackingType = (category, slug) =>
  category === 'cardio' ? 'distance_time' : category === 'stretching' || slug === 'plank' ? 'time' : 'weight_reps'

const read = async (name) => {
  const res = await fetch(`${BASE}/${name}`)
  if (!res.ok) throw new Error(`${BASE}/${name}: ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

const manifest = JSON.parse(await read('manifest.json'))
if (manifest.schema_version !== 1) throw new Error(`manifest schema_version ${manifest.schema_version}`)

const locale = async (code) => {
  const entry = manifest.locales.find((l) => l.code === code)
  if (!entry) throw new Error(`the snapshot has no ${code} file`)
  const body = await read(entry.file)
  if (createHash('sha256').update(body).digest('hex') !== entry.sha256.toLowerCase()) throw new Error(`${entry.file}: sha256 differs`)
  return JSON.parse(body).exercises
}

const english = await locale('en')
const spanish = new Map((await locale('es')).map((e) => [e.id, e.translation]))

const numbers = JSON.parse(readOptional(NUMBERS, 'utf8') ?? '{}')
let next = Math.max(0, ...Object.values(numbers)) + 1
for (const e of [...english].sort((a, b) => (a.slug < b.slug ? -1 : 1))) numbers[e.id] ??= next++
if (next > FIRST_OWN_NUMBER) throw new Error('no numbers left below the own exercises')

const list = english.map((e) => {
  const es = spanish.get(e.id)
  // A name the snapshot only has in English is not a Spanish one.
  const nameEs = es?.name_locale === 'es' ? es.name : e.translation.name
  return {
    n: numbers[e.id],
    id: e.id,
    slug: e.slug,
    name: RENAMED[e.slug]?.en ?? e.translation.name,
    name_es: RENAMED[e.slug]?.es ?? nameEs,
    muscle_group: e.muscle_group,
    secondary_muscles: e.secondary_muscles ?? [],
    equipment: e.equipment,
    category: e.category,
    tracking_type: trackingType(e.category, e.slug),
  }
})

const listed = new Set(list.map((e) => e.id))
const before = JSON.parse(readOptional(OUT, 'utf8') ?? '{"exercises":[]}').exercises
// As the server does: a snapshot under half of what is held is a broken one, not a mass removal.
if (2 * list.length < before.filter((e) => !e.hidden).length) throw new Error(`the snapshot lists only ${list.length} exercises`)
for (const e of before) if (!listed.has(e.id)) list.push({ ...e, hidden: true })
list.sort((a, b) => a.n - b.n)

// One entry to a line, so a change to the list can be read. The marker is what CI greps the web export
// for: the list is the phone's only.
writeFileSync(OUT, `{"marker":"lyftr-phone-only","exercises":[\n${list.map((e) => JSON.stringify(e)).join(',\n')}\n]}\n`)
const table = Object.entries(numbers).sort((a, b) => a[1] - b[1])
writeFileSync(NUMBERS, `{\n${table.map(([id, n]) => `"${id}": ${n}`).join(',\n')}\n}\n`)
console.log(`${list.length} exercises, ${list.filter((e) => e.hidden).length} hidden, from ${BASE} (${manifest.generated_at})`)
