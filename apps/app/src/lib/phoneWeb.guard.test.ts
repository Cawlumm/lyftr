import { existsSync } from 'fs'
import { join } from 'path'
import { codeOf, offenders } from '../testing/sourceScan'

// What can only show on the phone costs the web bundle nothing: Metro takes the `.web.tsx` beside
// each of these there, which draws nothing and names no module (apps/app/perf-budget.json).
const PHONE_ONLY = [
  'src/components/auth/PhoneEntry',
  'src/components/dashboard/SampleLine',
  'src/components/onboarding/HowItWorks',
  'src/components/settings/PhoneData',
]

const exported = (path: string) => [...codeOf(path).matchAll(/^export (?:function|const) (\w+)/gm)].map((m) => m[1])

it.each(PHONE_ONLY)('%s has an empty web twin with the same names', (path) => {
  const web = `${path}.web.tsx`
  expect(existsSync(join(__dirname, '..', '..', web))).toBe(true)
  expect(exported(web)).toEqual(exported(`${path}.tsx`))
  expect(codeOf(web)).not.toMatch(/\bimport\b|\brequire\b|\bfrom\s+['"]|<[A-Za-z]/)
})

// A name with its extension would take the phone's file on the web as well.
it('nobody names one of them with an extension', () => {
  const names = PHONE_ONLY.map((p) => p.split('/').pop()).join('|')
  expect(offenders([new RegExp(`(from|import|require)\\s*\\(?\\s*['"][^'"]*\\b(${names})\\.(tsx?|jsx?)['"]`)])).toEqual([])
})
