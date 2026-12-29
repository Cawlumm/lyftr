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
