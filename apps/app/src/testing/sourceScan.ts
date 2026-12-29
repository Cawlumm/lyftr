import { readFileSync, readdirSync } from 'fs'
import { join, relative, sep } from 'path'

// Shared by the structural guards (authNavigation, semanticColor, numericFields). They all
// need to walk the app's source and read it without comments, and they had a copy each —
// which had already drifted: only one of them stripped JSX block comments, so a note ABOUT
// a rule read as a violation of it, and one matched raw source for the same reason.

const MOBILE = join(__dirname, '..', '..')
const SKIP = new Set(['node_modules', '.expo', 'android', 'ios', 'dist'])

// As the guards name a file: from the app, with forward slashes.
const named = (p: string) => relative(MOBILE, p).split(sep).join('/')

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name.startsWith('.') || SKIP.has(e.name)) return []
    const p = join(dir, e.name)
    if (e.isDirectory()) return walk(p)
    return /\.tsx?$/.test(e.name) && !e.name.includes('.test.') ? [p] : []
  })

// Comments describe the rules these guards enforce; only code can break them. Stripping
// can only remove text, so it can hide a violation but never invent one.
//
// Splitting on /\r?\n/ rather than '\n' is load-bearing: the repo checks out CRLF, and a
// trailing \r is a line terminator that `.` will not match, so an end-anchored //.*
// silently strips nothing.
const withoutComments = (src: string): string =>
  src
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\/\/.*/, ''))
    .filter((l) => !l.trim().startsWith('*'))
    .join('\n')

/** A file's code, comments stripped, by its path relative to the app. */
export const codeOf = (path: string): string => withoutComments(readFileSync(join(MOBILE, path), 'utf8'))

/** Every source file under `dir` (relative to the app), tests left out. */
export const sourcesIn = (dir: string): string[] => walk(join(MOBILE, dir)).map(named)

/** Files whose code (not comments) matches any of `patterns`, repo-relative. Looks in the app's
 *  source unless `dirs`, relative to the app, names other places. */
export const offenders = (patterns: RegExp[], allowed: Set<string> = new Set(), dirs: string[] = ['src', 'app']): string[] =>
  dirs.flatMap((d) => walk(join(MOBILE, d)))
    .filter((p) => {
      const code = withoutComments(readFileSync(p, 'utf8'))
      return patterns.some((re) => re.test(code))
    })
    .map(named)
    .filter((p) => !allowed.has(p))
