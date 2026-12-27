import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// react-native-svg paints currentColor black unless told, so the dots of a menu were lost on dark.
it('has no icon of our own that asks for the current colour', () => {
  const code = readFileSync(join(__dirname, 'icons.ts'), 'utf8').replace(/\/\/.*$/gm, '')
  expect(code).not.toContain('currentColor')
})
