import { readdirSync, readFileSync, statSync } from 'fs'
import { dirname, join, relative } from 'path'
import { transformSync, traverse, types as t } from '@babel/core'

// On a phone a worklet is copied to the UI thread as source and gets what it captured from
// `this.__closure`, unpacked in its body. On the web and in jest it is an ordinary function, so what
// goes wrong passes every other test and then throws on the UI thread, where nothing catches it. This
// compiles every file the way a phone gets it and reads the copies. It lists what is allowed, not what
// is wrong:
//   - a captured name that is called, or handed on to be called, is one of our own worklets or a
//     library function made for it (LIBRARY); anything it cannot prove is one is refused
//   - nothing is called on a captured object, or taken out of one and then called (`haptic.tap()`):
//     hand it to scheduleOnRN instead
//   - no default in a parameter names something captured: it is read before the body unpacks it
// What it cannot see: a prop or a hook's result handed on, not called (`list.map(render)`), because it
// cannot tell a function from any other value there.
const LIBRARY: Record<string, readonly string[]> = {
  'react-native-reanimated': ['withTiming', 'withSpring', 'withSequence', 'withDelay', 'withRepeat', 'cancelAnimation', 'interpolate', 'interpolateColor'],
  'react-native-worklets': ['scheduleOnRN'],
}
// These take a function to run on the JS side, so what they are given need not be a worklet.
const TO_JS = ['scheduleOnRN']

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
    presets: [['@babel/preset-typescript', { allExtensions: true, isTSX: filename.endsWith('x'), onlyRemoveTypeImports: true }]],
    plugins: ['@babel/plugin-syntax-jsx', ...(native ? [['react-native-worklets/plugin', { disableSourceMaps: true }]] : [])],
  })!.ast!

const isFunction = (n: t.Node | null | undefined): n is t.Function => t.isFunction(n)
const isWorklet = (n: t.Node | null | undefined) => isFunction(n) && t.isBlockStatement(n.body) && n.body.directives.some((d) => d.value.value === 'worklet')
const nameOf = (n: t.Identifier | t.StringLiteral) => (t.isIdentifier(n) ? n.name : n.value)

const parsed = new Map<string, t.File>()
function load(file: string): t.File | null {
  if (!parsed.has(file)) {
    let source: string
    try {
      source = readFileSync(file, 'utf8')
    } catch (e) {
      if (['ENOENT', 'EISDIR', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '')) return null
      throw e
    }
    parsed.set(file, parse(source, file, false))
  }
  return parsed.get(file)!
}
const resolve = (from: string, path: string) => ['.ts', '.tsx', '/index.ts', '/index.tsx'].map((ext) => join(dirname(from), path) + ext)

type Kind = 'worklet' | 'library' | 'function' | 'value' | 'unknown'
/** What `name` is, as this file knows it. Anything not declared in plain sight is 'unknown'. */
function kindOf(file: string, name: string): Kind {
  const ast = load(file)
  if (!ast) return 'unknown'
  const seen: Kind[] = []
  const declared = (n: t.Node | null | undefined): Kind => (isFunction(n) ? (isWorklet(n) ? 'worklet' : 'function') : t.isLiteral(n) || t.isObjectExpression(n) || t.isArrayExpression(n) || t.isTSAsExpression(n) ? 'value' : 'unknown')
  const follow = (path: string, original: string): Kind => {
    if (!path.startsWith('.')) return LIBRARY[path]?.includes(original) ? 'library' : 'unknown'
    return resolve(file, path).map((f) => kindOf(f, original)).find((k) => k !== 'unknown') ?? 'unknown'
  }
  traverse(ast, {
    FunctionDeclaration(p) {
      if (p.node.id?.name === name) seen.push(declared(p.node))
    },
    VariableDeclarator(p) {
      if (t.isIdentifier(p.node.id, { name })) seen.push(declared(p.node.init))
      else if (Object.keys(t.getBindingIdentifiers(p.node.id)).includes(name)) seen.push('unknown')
    },
    ImportDeclaration(p) {
      for (const s of p.node.specifiers)
        if (s.local.name === name) seen.push(t.isImportSpecifier(s) ? follow(p.node.source.value, nameOf(s.imported)) : 'unknown')
    },
    ExportNamedDeclaration(p) {
      if (!p.node.source) return
      for (const s of p.node.specifiers) if (t.isExportSpecifier(s) && nameOf(s.exported) === name) seen.push(follow(p.node.source.value, s.local.name))
    },
    ExportAllDeclaration(p) {
      const k = follow(p.node.source.value, name)
      if (k !== 'unknown') seen.push(k)
    },
    // A parameter is a worklet when every call in this file gives it one, or nothing.
    Function(p) {
      const at = p.node.params.findIndex((x) => Object.keys(t.getBindingIdentifiers(x)).includes(name))
      if (at < 0) return
      const called = t.isFunctionDeclaration(p.node) ? p.node.id?.name : t.isVariableDeclarator(p.parent) && t.isIdentifier(p.parent.id) ? p.parent.id.name : undefined
      const plainParam = t.isIdentifier(p.node.params[at])
      // One that leaves the file can be called from anywhere.
      const statement = p.isFunctionDeclaration() ? p : p.parentPath?.isVariableDeclarator() ? p.parentPath.parentPath : null
      const exported = !!statement?.parentPath?.isExportDeclaration()
      let calls = 0
      let given = plainParam && !!called && !exported
      if (given)
        traverse(ast, {
          CallExpression(c) {
            if (!t.isIdentifier(c.node.callee, { name: called })) return
            calls++
            const arg = c.node.arguments[at]
            if (arg && !isWorklet(arg)) given = false
          },
        })
      seen.push(given && calls > 0 ? 'worklet' : 'unknown')
    },
  })
  if (seen.length === 0) return 'unknown'
  return seen.every((k) => k === seen[0]) ? seen[0] : seen.includes('function') ? 'function' : 'unknown'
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
  const out = new Set<string>()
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
        // The same thing under another name: `const f = plain`, `const { tap } = haptic`, and what the
        // compiler makes of `also?.()`.
        const alias = new Map<string, string>()
        const takenOut = new Map<string, string>()
        const real = (name: string): string => alias.get(name) ?? name
        const renamed = (to: t.Node, from: t.Node | null | undefined) => {
          let root = from
          while (t.isMemberExpression(root) || t.isOptionalMemberExpression(root)) root = root.object
          if (!t.isIdentifier(root) || !captured.has(real(root.name))) return
          if (t.isIdentifier(to) && t.isIdentifier(from)) alias.set(to.name, real(root.name))
          else for (const name of Object.keys(t.getBindingIdentifiers(to))) takenOut.set(name, real(root.name))
        }
        p.traverse({
          VariableDeclarator: (v) => renamed(v.node.id, v.node.init),
          AssignmentExpression: (v) => renamed(v.node.left, v.node.right),
        })
        for (const param of p.get('params'))
          param.traverse({
            Identifier(i) {
              if (i.isReferencedIdentifier() && captured.has(i.node.name)) out.add(`a parameter's default reads "${i.node.name}", which is not there yet`)
            },
          })
        // A parameter that is itself a default is not "inside" the pattern traversed above.
        for (const param of p.node.params) if (t.isAssignmentPattern(param) && t.isIdentifier(param.right) && captured.has(param.right.name)) out.add(`a parameter's default reads "${param.right.name}", which is not there yet`)
        const call = (node: t.CallExpression | t.OptionalCallExpression) => {
          const { callee } = node
          if (t.isIdentifier(callee) && takenOut.has(callee.name)) out.add(`calls ${callee.name}(), taken out of ${takenOut.get(callee.name)}`)
          else if (t.isIdentifier(callee) && captured.has(real(callee.name))) {
            const kind = kindOf(file, real(callee.name))
            if (kind !== 'worklet' && kind !== 'library') out.add(`calls ${real(callee.name)}(), which is not known to be a worklet`)
          }
          if (t.isMemberExpression(callee) || t.isOptionalMemberExpression(callee)) {
            let root: t.Node = callee.object
            while (t.isMemberExpression(root) || t.isOptionalMemberExpression(root)) root = root.object
            if (t.isIdentifier(root) && captured.has(real(root.name))) out.add(`calls ${real(root.name)}...${t.isIdentifier(callee.property) ? callee.property.name : ''}() on something captured`)
          }
          if (t.isIdentifier(callee) && TO_JS.includes(real(callee.name))) return
          for (const arg of node.arguments)
            if (t.isIdentifier(arg) && captured.has(real(arg.name)) && kindOf(file, real(arg.name)) === 'function') out.add(`hands on ${real(arg.name)}, which is not a worklet`)
        }
        p.traverse({ CallExpression: (c) => call(c.node), OptionalCallExpression: (c) => call(c.node) })
      },
    })
  }
  return [...out]
}

describe('worklets as a phone runs them', () => {
  // Each of these works on the web and in jest, and throws on a phone.
  const wrong: Record<string, [code: string, said: string]> = {
    'a default that names something captured': [`const out = 1; export const ease = (ms, easing = out) => { 'worklet'; return { ms, easing } }`, `default reads "out"`],
    'a default inside a destructured parameter': [`const out = 1; export const ease = ({ ms, easing = out }) => { 'worklet'; return { ms, easing } }`, `default reads "out"`],
    'a plain function of the same file': [`const plain = () => 1; export const move = () => { 'worklet'; return plain() }`, 'calls plain()'],
    'a plain function of another file': [`import { flightMs } from './barPath'; export const move = () => { 'worklet'; return flightMs() }`, 'calls flightMs()'],
    'a prop called in a gesture': [`export function Sheet({ onClose }) { return Gesture.Pan().onEnd(() => { 'worklet'; onClose() }) }`, 'calls onClose()'],
    'a hook result called when an animation ends': [`export function Row() { const go = useGo(); return withTiming(1, {}, () => { 'worklet'; go() }) }`, 'calls go()'],
    'a setState': [`export function Row() { const [on, setOn] = useState(false); return () => { 'worklet'; setOn(true) } }`, 'calls setOn()'],
    'a useCallback function': [`export function Row() { const save = useCallback(() => {}, []); return () => { 'worklet'; save() } }`, 'calls save()'],
    'a method of a captured object': [`import { haptic } from '../../lib/haptics'; export const land = () => { 'worklet'; haptic.tap() }`, 'calls haptic...tap()'],
    'a function taken out of a captured object': [`import { haptic } from '../../lib/haptics'; export const land = () => { 'worklet'; const { tap } = haptic; tap() }`, 'calls tap(), taken out of haptic'],
    'a plain function under another name': [`const plain = () => 1; export const move = () => { 'worklet'; const f = plain; return f() }`, 'calls plain()'],
    'a function from a package': [`import { formatNumber } from '@lyftr/shared'; export const move = () => { 'worklet'; return formatNumber(1) }`, 'calls formatNumber()'],
    'a plain function handed to map': [`const plain = (x) => x; export const move = () => { 'worklet'; return [1].map(plain) }`, 'hands on plain'],
    'a re-export through an index file': [`import { linkProps } from '../ui'; export const move = () => { 'worklet'; linkProps() }`, 'calls linkProps()'],
    'an optional call': [`export function go(also) { return () => { 'worklet'; also?.() } }; go(() => {})`, 'calls also()'],
  }
  it.each(Object.entries(wrong))('refuses %s', (_name, [code, said]) => {
    expect(mistakes(code, join(APP, 'src/components/onboarding/example.ts'))).toEqual([expect.stringContaining(said)])
  })

  it('lets our own worklets through, wherever they are declared', () => {
    const fine = `
      import { platePose } from './barPath'
      import { withTiming } from 'react-native-reanimated'
      import { scheduleOnRN } from 'react-native-worklets'
      import { haptic } from '../../lib/haptics'
      const plain = () => 1
      const own = () => { 'worklet'; return 1 }
      function there(also) { return () => { 'worklet'; also?.() } }
      there(() => { 'worklet' }); there()
      export const move = () => { 'worklet'; own(); platePose(); scheduleOnRN(haptic.tap); scheduleOnRN(plain); return withTiming(1) }`
    expect(mistakes(fine, join(APP, 'src/components/onboarding/example.ts'))).toEqual([])
  })

  it('finds nothing to refuse anywhere in the app', () => {
    const found: string[] = []
    let seen = 0
    for (const file of [...files(join(APP, 'src')), ...files(join(APP, 'app'))]) {
      const source = readFileSync(file, 'utf8')
      if (!/react-native-(reanimated|worklets)|gesture-handler|'worklet'/.test(source)) continue
      seen += copies(source, file).length
      for (const m of mistakes(source, file)) found.push(`${relative(APP, file)}: ${m}`)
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
