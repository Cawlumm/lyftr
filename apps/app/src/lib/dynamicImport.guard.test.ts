import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'

// A dynamic import() makes a separate file. A browser fetches it; a phone may have nowhere to fetch it
// from, and then whatever waited for it never comes. So only .web files may use one.
// These two are older: a store build keeps them in the app, so they work there, but not in Expo Go
// without dev mode.
const KNOWN = ['src/lib/documentModules.ts', 'src/lib/photoModules.ts']
const root = join(__dirname, '../..')
const files = ['app', 'src'].flatMap((dir) =>
  (readdirSync(join(root, dir), { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/(\.test\.tsx?|\.d\.ts)$/.test(f)).map((f) => join(dir, f)),
)

it('only web files use a dynamic import', () => {
  expect(files.length).toBeGreaterThan(100)
  const found = files.filter((f) => !/\.web\.tsx?$/.test(f) && /(?<!typeof )\bimport\(/.test(readFileSync(join(root, f), 'utf8').replace(/\/\/.*$/gm, '')))
  expect(found.sort()).toEqual(KNOWN)
})
