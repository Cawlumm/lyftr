import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { difference } from './runner'

// A rule without a case in both languages drifts, so a case file that only one reads fails here.
const stores = join(__dirname, '..', '..', '..', '..', '..', 'backend', 'stores')
const read = (dir: string, end: string) => readdirSync(dir).filter((f) => f.endsWith(end)).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n')
const files = readdirSync(__dirname).filter((f) => f.endsWith('.json'))

it.each(files)('%s names its rule and is run by Go and by Jest', (name) => {
  const rule = name.replace('.json', '')
  expect(JSON.parse(readFileSync(join(__dirname, name), 'utf8')).rule).toBe(rule)
  expect(read(stores, '_test.go')).toContain(`"${rule}"`)
  expect(read(join(__dirname, '..'), '.test.ts')).toContain(`cases/${name}'`)
})

it('allows numbers a thousandth apart and nothing else', () => {
  expect(difference({ a: [1.0005] }, { a: [1] })).toBeNull()
  expect(difference({ a: 1.01 }, { a: 1 })).toBe('answer.a: 1.01, want 1')
  expect(difference([2, 1], [1, 2])).toBe('answer.0: 2, want 1')
  expect(difference({ a: 1 }, { a: 1, b: null })).toBe('answer.b: undefined, want null')
  expect(difference({ a: 1, b: undefined }, { a: 1 })).toBeNull()
})
