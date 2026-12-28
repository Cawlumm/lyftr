import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { difference } from './runner'

// A rule without a case in both languages drifts, so a case file that only one reads fails here.
const backend = join(__dirname, '..', '..', '..', '..', '..', 'backend')
const read = (dir: string, end: string) => readdirSync(dir).filter((f) => f.endsWith(end)).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n')
const goTests = () => ['stores', 'controllers', 'phonesync'].map((pkg) => read(join(backend, pkg), '_test.go')).join('\n')
const files = readdirSync(__dirname).filter((f) => f.endsWith('.json'))

it.each(files)('%s names its rule and is run by Go and by Jest', (name) => {
  const rule = name.replace('.json', '')
  expect(JSON.parse(readFileSync(join(__dirname, name), 'utf8')).rule).toBe(rule)
  expect(goTests()).toContain(`"${rule}"`)
  expect(read(join(__dirname, '..'), '.test.ts')).toContain(`cases/${name}'`)
})

it('allows the last bits of a float and nothing else', () => {
  expect(difference({ a: [0.1 + 0.2] }, { a: [0.3] })).toBeNull()
  expect(difference({ a: 100.0000005 }, { a: 100 })).toBe('answer.a: 100.0000005, want 100')
  expect(difference({ a: 1.01 }, { a: 1 })).toBe('answer.a: 1.01, want 1')
  expect(difference([2, 1], [1, 2])).toBe('answer.0: 2, want 1')
  expect(difference({ a: 1 }, { a: 1, b: null })).toBe('answer.b: undefined, want null')
  expect(difference({ a: 1, b: undefined }, { a: 1 })).toBeNull()
})

const root = join(__dirname, '..', '..', '..', '..', '..')
const text = (path: string) => readFileSync(join(root, path), 'utf8')

// The case files lie outside the Go module, so Go's test cache does not see a changed answer.
it.each([
  '.github/workflows/ci.yml', 'docs/guides/phone.md', 'backend/stores/shared_cases_test.go', 'backend/sharedcases/sharedcases.go',
])(
  '%s runs the Go cases with -count=1', (path) => {
    const runs = text(path).split('\n').filter((line) => /go test .*(\.\/\.\.\.|SharedCases)/.test(line))
    expect(runs.length).toBeGreaterThan(0)
    expect(runs.filter((line) => !line.includes('-count=1'))).toEqual([])
  })

// This file reads the Go tests, so a change to them alone has to run it.
it('the app job runs when the Go side of the cases changes', () => {
  const mobile = /\n {12}mobile:\n((?: {14}.*\n)+)/.exec(text('.github/workflows/ci.yml'))?.[1]
  for (const path of ['stores/**_test.go', 'controllers/**_test.go', 'phonesync/**_test.go', 'sharedcases/**']) expect(mobile).toContain(`- 'backend/${path}'`)
})
