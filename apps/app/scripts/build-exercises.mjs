// Writes the exercise list: assets/exercises.json, which the phone carries, and the same file in
// backend/oedb, which is built into the server. No steps, no pictures, no image ids: see the guard in
// src/phone/exerciseList.test.ts.
//
// assets/exercises.json is the source. To change the list, edit it and run
//
//   node scripts/build-exercises.mjs
//
// A new entry needs name, name_es, muscle_group, equipment and category; the rest is filled in. A
// number is given once, in exercise-numbers.json, and never changes: every workout on a phone names
// its exercises by the lasting id, but the screens of one run name them by number. To take an exercise
// away, set "hidden": true: an entry never goes, so history still reads.
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const LIST = fileURLToPath(new URL('../assets/exercises.json', import.meta.url))
const SERVER = fileURLToPath(new URL('../../../backend/oedb/exercises.json', import.meta.url))
const NUMBERS = fileURLToPath(new URL('./exercise-numbers.json', import.meta.url))

// Own numbers start at 100000 (store.ts), so the bundled ones stay below it.
const FIRST_OWN_NUMBER = 100000

// The server's rule (shared/src/phone/trackingDefault.ts, which the list is tested against).
const trackingType = (category, slug) =>
  category === 'cardio' ? 'distance_time' : category === 'stretching' || slug === 'plank' ? 'time' : 'weight_reps'

const slugOf = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

const numbers = JSON.parse(readFileSync(NUMBERS, 'utf8'))
let next = Math.max(...Object.values(numbers)) + 1

const list = JSON.parse(readFileSync(LIST, 'utf8')).exercises.map((e) => {
  for (const field of ['name', 'name_es', 'muscle_group', 'equipment', 'category']) {
    if (!e[field]) throw new Error(`${e.name ?? e.id}: no ${field}`)
  }
  const id = e.id ?? randomUUID()
  const slug = e.slug ?? slugOf(e.name)
  return {
    n: (numbers[id] ??= next++),
    id,
    slug,
    name: e.name,
    name_es: e.name_es,
    muscle_group: e.muscle_group,
    secondary_muscles: e.secondary_muscles ?? [],
    equipment: e.equipment,
    category: e.category,
    tracking_type: trackingType(e.category, slug),
    ...(e.hidden ? { hidden: true } : {}),
  }
}).sort((a, b) => a.n - b.n)

if (next > FIRST_OWN_NUMBER) throw new Error('no numbers left below the own exercises')
for (const field of ['id', 'slug', 'name']) {
  const seen = new Set()
  for (const e of list) if (seen.size === seen.add(e[field]).size) throw new Error(`two exercises with the ${field} ${e[field]}`)
}
const listed = new Set(list.map((e) => e.id))
const gone = Object.keys(numbers).filter((id) => !listed.has(id))
if (gone.length) throw new Error(`taken out of the list, hide them instead: ${gone.join(', ')}`)

// One entry to a line, so a change to the list can be read. The marker is what CI greps the web export
// for: the list is not for the browser.
const body = `{"marker":"lyftr-phone-only","exercises":[\n${list.map((e) => JSON.stringify(e)).join(',\n')}\n]}\n`
writeFileSync(LIST, body)
writeFileSync(SERVER, body)
const table = Object.entries(numbers).sort((a, b) => a[1] - b[1])
writeFileSync(NUMBERS, `{\n${table.map(([id, n]) => `"${id}": ${n}`).join(',\n')}\n}\n`)
console.log(`${list.length} exercises, ${list.filter((e) => e.hidden).length} hidden`)
