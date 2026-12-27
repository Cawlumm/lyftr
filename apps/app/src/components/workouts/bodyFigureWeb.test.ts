import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

// metro.config.js leaves the female figure out of the web export. Drawing it would draw nothing.
const sources = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name)
  if (statSync(path).isDirectory()) return sources(path)
  return /\.tsx$/.test(name) && !/\.test\./.test(name) ? [path] : []
})

it('no screen asks the muscle diagram for a gender', () => {
  const app = join(__dirname, '../../..')
  const asking = [...sources(join(app, 'src')), ...sources(join(app, 'app'))].filter((path) => {
    const text = readFileSync(path, 'utf8')
    return text.includes("from 'react-native-body-highlighter'") && /\bgender=/.test(text)
  })
  expect(asking).toEqual([])
})

it('every muscle diagram is drawn without the outline the web export leaves out', () => {
  const app = join(__dirname, '../../..')
  for (const path of [...sources(join(app, 'src')), ...sources(join(app, 'app'))]) {
    const text = readFileSync(path, 'utf8')
    if (!text.includes("from 'react-native-body-highlighter'")) continue
    // Each `<Body data=` or `<Body` opening the library's component says so.
    for (const tag of text.match(/<Body\b(?=[^>]*\b(data|side)=)[\s\S]*?\/>/g) ?? []) expect(tag).toContain('border="none"')
  }
})
