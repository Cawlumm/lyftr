import { existsSync, readdirSync, readFileSync, statSync } from 'fs'
import { dirname, join, relative } from 'path'
import { transformSync, traverse, types as t } from '@babel/core'

// On a phone a worklet is copied to the UI thread as source and gets what it captured from
// `this.__closure`, unpacked in its body. On the web and in jest it is an ordinary function, so two
// mistakes pass every other test and then throw on the UI thread, which on iOS closes the app:
//   - a default parameter that names something captured (it is read before the body unpacks it)
//   - a call to a function of ours that is not a worklet itself
// This compiles every file the way a phone gets it and reads the copies.

const APP = join(__dirname, '../..')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return files(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$|\.web\.tsx?$/.test(name) ? [path] : []
  })
}

const parse = (code: string, filename: string, native: boolean) =>
  transformSync(code, {
    filename, ast: true, code: false, babelrc: false, configFile: false,
    presets: [['@babel/preset-typescript', { allExtensions: true, isTSX: filename.endsWith('x') }]],
    plugins: ['@babel/plugin-syntax-jsx', ...(native ? [['react-native-worklets/plugin', { disableSourceMaps: true }]] : [])],
  })!.ast!

const isWorklet = (f: t.Function) => t.isBlockStatement(f.body) && f.body.directives.some((d) => d.value.value === 'worklet')

const parsed = new Map<string, t.File>()
/** Whether `name`, as this file knows it, is a function of ours that never says it is a worklet. */
function plainFunction(file: string, name: string): boolean {
  if (!parsed.has(file)) {
    if (!existsSync(file)) return false
    parsed.set(file, parse(readFileSync(file, 'utf8'), file, false))
  }
  let plain = false
  let from: { path: string; name: string } | null = null
  traverse(parsed.get(file)!, {
    FunctionDeclaration(p) {
      if (p.node.id?.name === name && !isWorklet(p.node)) plain = true
    },
    VariableDeclarator(p) {
      const { id, init } = p.node
      if (t.isIdentifier(id, { name }) && (t.isArrowFunctionExpression(init) || t.isFunctionExpression(init)) && !isWorklet(init)) plain = true
    },
    ImportSpecifier(p) {
      const decl = p.parent as t.ImportDeclaration
      if (p.node.local.name === name && decl.source.value.startsWith('.')) from = { path: decl.source.value, name: t.isIdentifier(p.node.imported) ? p.node.imported.name : p.node.imported.value }
    },
  })
  if (!from) return plain
  const { path, name: original } = from as { path: string; name: string }
  const base = join(dirname(file), path)
  return ['.ts', '.tsx', '/index.ts', '/index.tsx'].some((ext) => plainFunction(base + ext, original))
}

/** The copies of a file's worklets, as the UI thread is given them. */
function copies(source: string, file: string): string[] {
  const found: string[] = []
  traverse(parse(source, file, true), {
    ObjectProperty(p) {
      if (t.isIdentifier(p.node.key, { name: 'code' }) && t.isStringLiteral(p.node.value) && /^\(?(async )?function/.test(p.node.value.value)) found.push(p.node.value.value)
    },
  })
  return found
}

function mistakes(source: string, file: string): string[] {
  parsed.set(file, parse(source, file, false))
  const out: string[] = []
  for (const code of copies(source, file)) {
    traverse(parse(`(${code})`, 'worklet.js', false), {
      Function(p) {
        if (p.getFunctionParent()) return
        const captured = new Set<string>()
        p.traverse({
          VariableDeclarator(v) {
            if (t.isMemberExpression(v.node.init) && t.isIdentifier(v.node.init.property, { name: '__closure' }))
              for (const name of Object.keys(t.getBindingIdentifiers(v.node.id))) captured.add(name)
          },
        })
        const named = t.isFunctionExpression(p.node) ? (p.node.id?.name ?? '') : ''
        for (const param of p.get('params'))
          if (param.isAssignmentPattern())
            param.traverse({
              Identifier(i) {
                if (i.isReferencedIdentifier() && captured.has(i.node.name)) out.push(`${named}: the default parameter reads "${i.node.name}", which is not there yet`)
              },
            })
        p.traverse({
          CallExpression(c) {
            const callee = c.node.callee
            if (t.isIdentifier(callee) && captured.has(callee.name) && plainFunction(file, callee.name)) out.push(`${named}: calls ${callee.name}(), which is not a worklet`)
          },
        })
      },
    })
  }
  return out
}

describe('worklets as a phone runs them', () => {
  it('finds both mistakes', () => {
    const bad = `
      import { flightMs, platePose } from './barPath'
      const out = 1
      const ease = (ms, easing = out) => { 'worklet'; return { ms, easing } }
      const plain = () => 1
      const move = () => { 'worklet'; platePose(); return plain() + flightMs() + ease(1) }`
    const found = mistakes(bad, join(APP, 'src/components/onboarding/example.ts')).map((m) => m.replace(/^\S+ /, ''))
    expect(found.sort()).toEqual(['calls flightMs(), which is not a worklet', 'calls plain(), which is not a worklet', 'the default parameter reads "out", which is not there yet'])
  })

  it('has neither mistake anywhere in the app', () => {
    const found: string[] = []
    let seen = 0
    for (const file of [...files(join(APP, 'src')), ...files(join(APP, 'app'))]) {
      const source = readFileSync(file, 'utf8')
      if (!/react-native-(reanimated|worklets)|gesture-handler|'worklet'/.test(source)) continue
      seen += copies(source, file).length
      for (const m of mistakes(source, file)) found.push(`${relative(APP, file)} ${m}`)
    }
    expect(seen).toBeGreaterThan(50)
    expect(found).toEqual([])
  }, 120_000)

  // Without the copies a worklet cannot reach a phone's UI thread at all.
  it.each([['ios', false], ['android', false], ['web', true]])('leaves the copies out on the web only: %s', (platform, left) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const config = require('../../babel.config.js')({ caller: (ask: (c: { platform: string }) => boolean) => ask({ platform }) })
    expect(config.plugins.at(-1)).toEqual(['react-native-worklets/plugin', { omitNativeOnlyData: left }])
  })
})
