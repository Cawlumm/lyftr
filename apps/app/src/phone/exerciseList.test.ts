import { defaultTrackingType } from '@lyftr/shared/src/phone/trackingDefault'
import { createHash } from 'crypto'
import list from '../../assets/exercises.json'
import table from '../../scripts/exercise-numbers.json'
import { offenders } from '../testing/sourceScan'

// The list the phone carries (scripts/build-exercises.mjs).
const all: Record<string, unknown>[] = list.exercises
const numbers: Record<string, number> = table

it('holds the whole catalogue', () => {
  expect(all.length).toBeGreaterThanOrEqual(873)
})

// Steps and pictures are not ours to ship. A field not named here cannot slip in.
it('holds names, muscles, gear and kind, and nothing else', () => {
  const fields = ['n', 'id', 'slug', 'name', 'name_es', 'muscle_group', 'secondary_muscles', 'equipment', 'category', 'tracking_type', 'hidden']
  expect([...new Set(all.flatMap((e) => Object.keys(e)))].filter((k) => !fields.includes(k))).toEqual([])
  const text = JSON.stringify(list)
  expect(text).not.toMatch(/https?:|\/\/|\.(jpe?g|png|gif|webp|mp4)\b|data:/i)
  // The old picture ids are names joined by underscores ("Barbell_Curl").
  expect(text.match(/"[^"]*[A-Za-z0-9]_[A-Z0-9][^"]*"/g)).toBeNull()
  // Nor the image records' own ids: the only ids are the exercises'.
  const ids = text.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) ?? []
  expect(ids).toHaveLength(all.length)
})

it('shows no trademark as a name', () => {
  const shown = all.flatMap((e) => [e.name, e.name_es] as string[])
  expect(shown.filter((n) => /bosu|stairmaster|prowler|battling rope/i.test(n))).toEqual([])
})

it('gives each exercise one number below the own ones, the one in the table', () => {
  expect(all.filter((e) => numbers[e.id as string] !== e.n)).toEqual([])
  expect(Object.keys(numbers)).toHaveLength(all.length)
  expect(new Set(all.map((e) => e.n)).size).toBe(all.length)
  expect(all.filter((e) => !((e.n as number) > 0 && (e.n as number) < 100000))).toEqual([])
})

// A number once given is in saved programs and open screens. Added ones come after 873 and do not
// touch this; if it fails, a number changed or an entry went.
it('never changes a number that was given', () => {
  const first = Object.entries(numbers).filter(([, n]) => n <= 873).sort((a, b) => a[1] - b[1])
  expect(first).toHaveLength(873)
  expect(createHash('sha256').update(first.map(([id, n]) => `${n} ${id}`).join('\n')).digest('hex')).toBe('5c058b871b0815a070569ef9cf1032dd47b859ae0c45de7d1d481a7fce379227')
})

// The script cannot import the app's rule, so the list is held to it here (cases/defaultTrackingType.json).
it('asks for each set what the server would', () => {
  expect(all.filter((e) => e.tracking_type !== defaultTrackingType(e.category as string, e.slug as string))).toEqual([])
})

// Not in the web bundle: only the native side of this folder names the file, and the marker in it is
// what CI greps the web export for, should something else find a way.
it('is carried by the phone alone', () => {
  expect(list.marker).toBe('lyftr-phone-only')
  expect(offenders([/['"`][^'"`\n]*exercises\.json['"`]/])).toEqual(['src/phone/index.ts'])
})
