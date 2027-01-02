import { readdirSync } from 'fs'
import { join } from 'path'

// Macs and Windows see Pad.tsx and pad.ts as one name, so an import of './Pad' finds the wrong file there.
const root = join(__dirname, '../..')
const modules = ['app', 'src'].flatMap((dir) =>
  (readdirSync(join(root, dir), { recursive: true }) as string[])
    .filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.'))
    .map((f) => join(dir, f).replace(/(\.(web|native|ios|android|d))*\.tsx?$/, '')),
)

it('no two files are told apart by capital letters only', () => {
  expect(modules.length).toBeGreaterThan(100)
  const names = [...new Set(modules)]
  const seen = new Map<string, string>()
  const clashes = names.filter((n) => {
    const first = seen.get(n.toLowerCase())
    seen.set(n.toLowerCase(), n)
    return first !== undefined
  })
  expect(clashes).toEqual([])
})

// Metro tries one ending after the other, .web.ts and .ts before .web.tsx: beside X.ts the browser never gets X.web.tsx.
it('a file for the web has the same ending as the one it stands in for', () => {
  const files = ['app', 'src'].flatMap((dir) => (readdirSync(join(root, dir), { recursive: true }) as string[]).map((f) => join(dir, f)))
  const twins = files.filter((f) => /\.web\.tsx$/.test(f) && files.includes(f.replace(/\.web\.tsx$/, '.ts')))
  expect(files.some((f) => f.endsWith('.web.tsx'))).toBe(true)
  expect(twins).toEqual([])
})
