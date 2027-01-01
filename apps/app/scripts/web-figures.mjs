#!/usr/bin/env node
// The figures for the web export. The phone has each picture as a module of its own; in a browser that is some 250
// bytes of script for each figure, so there a figure is one short entry in a list and its files are named by it.
//
//   node scripts/web-figures.mjs write   writes src/components/figures/webFigures.generated.ts (exercise-figures.py does)
//   node scripts/web-figures.mjs copy    puts the pictures into dist/assets/figures (npm run export:web does), or in
//                                        the folder named after it
//
// A file's name holds a hash of what the figure looks like, as Metro's own names do: nginx tells browsers to keep
// all of /assets/ for good, so a figure that was redrawn has to be a new name.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const app = join(dirname(fileURLToPath(import.meta.url)), '..')
const figures = join(app, 'assets/figures')
const list = join(app, 'src/components/figures/webFigures.generated.ts')
const table = readFileSync(join(app, 'src/components/figures/figures.generated.ts'), 'utf8')

// The goal plans ask for a move by its name (goals/figures.tsx). Most of those are no exercise of the
// catalogue; these are. One with an underscore is always asked for by name.
const NAMED = ['inverted-row', 'pullups', 'pushups']

// How much of an id tells an exercise. Two of the catalogue that begin alike would show each other's figure.
const ID = 8
const ids = JSON.parse(readFileSync(join(app, 'assets/exercises.json'), 'utf8')).exercises.map((e) => e.id.slice(0, ID))
if (new Set(ids).size !== ids.length) throw new Error(`Two exercises begin with the same ${ID} letters of their id`)

const all = [...table.matchAll(/^ {2}'([^']+)': \{ row: /gm)].map(([, slug]) => {
  const ext = ['avif', 'webp'].find((e) => table.includes(`/figures/${slug}.${e}')`))
  const files = { '-row.webp': `row/${slug}.webp`, '-still.webp': `still/${slug}.webp`, ...(ext ? { [`.${ext}`]: `${slug}.${ext}` } : {}) }
  const hash = createHash('sha256')
  for (const file of Object.values(files)) hash.update(readFileSync(join(figures, file)))
  return { slug, files, name: hash.digest('hex').slice(0, 8), moves: { avif: 'a', webp: 'w' }[ext] ?? '-' }
})
// A figure can be the picture of two exercises.
const uids = {}
for (const [, id, slug] of table.matchAll(/^ {2}'([0-9a-f-]{36})': '([^']+)'/gm)) (uids[slug] ??= []).push(id.slice(0, ID))
if (!all.length || !Object.keys(uids).length) throw new Error('No figures in figures.generated.ts')

const text = [
  '// Written by scripts/web-figures.mjs. Do not edit.', '',
  '/** One after the other: how the exercise\'s id begins (8), the name of its files (8), and how it moves (a, w or -). */',
  'export const BY_UID =', all.flatMap((f) => (uids[f.slug] ?? []).map((id) => `  '${id}${f.name}${f.moves}'`)).join(' +\n'), '',
  '/** Those asked for by name: the same without the id. */',
  'export const BY_NAME: Record<string, string> = {', ...all.filter((f) => !uids[f.slug] || f.slug.includes('_') || NAMED.includes(f.slug)).map((f) => `  '${f.slug}': '${f.name}${f.moves}',`), '}', '',
].join('\n')

if (process.argv[2] === 'write') writeFileSync(list, text)
else if (process.argv[2] === 'copy') {
  // Compared without line ends, which a checkout on Windows changes.
  const lines = (s) => s.split(/\r?\n/).join('\n')
  if (!existsSync(list) || lines(readFileSync(list, 'utf8')) !== text) throw new Error('webFigures.generated.ts is not of these pictures: run node scripts/web-figures.mjs write')
  const out = process.argv[3] ?? join(app, 'dist/assets/figures')
  mkdirSync(out, { recursive: true })
  for (const { files, name } of all) for (const [end, file] of Object.entries(files)) copyFileSync(join(figures, file), join(out, name + end))
  console.log(`${all.length} figures in ${out}`)
} else throw new Error('Say write or copy')
