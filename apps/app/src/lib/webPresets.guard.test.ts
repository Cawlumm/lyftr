import { readFileSync } from 'fs'
import { join } from 'path'
import { offenders } from '../testing/sourceScan'

// metro.config.js leaves these out of the web export, where using one would do nothing or throw.
const LEFT_OUT = 'Bounce|Flip|LightSpeed|Pinwheel|Roll|Rotate|Stretch'

it('nobody uses an entrance or exit that the web export leaves out', () => {
  expect(offenders([new RegExp(`\\{[^}]*\\b(${LEFT_OUT})(In|Out)[^}]*\\}\\s*from ['"]react-native-reanimated`)], new Set())).toEqual([])
})
it('nor gesture-handler, which only the phone loads', () => {
  expect(offenders([/from ['"]react-native-gesture-handler/, /require\(['"]react-native-gesture-handler/], new Set())).toEqual([])
})
it('and metro leaves out just those', () => {
  const config = readFileSync(join(__dirname, '../../metro.config.js'), 'utf8')
  expect(config).toContain(`(${LEFT_OUT.replace('LightSpeed', 'Lightspeed')})\\.js`)
})
