import { readFileSync } from 'fs'
import { join } from 'path'

// The app (through the local module's pod) and the widget extension each compile their own copy of
// the type ActivityKit pairs them by. A field added to one copy only makes the extension draw
// nothing, with no error anywhere, so the two files are held byte for byte.
describe('the Live Activity attributes', () => {
  it('are the same file in the module and in the extension', () => {
    const root = join(__dirname, '..', '..')
    const inModule = readFileSync(join(root, 'modules/workout-activity/ios/WorkoutActivityAttributes.swift'), 'utf8')
    const inTarget = readFileSync(join(root, 'targets/workout-activity/WorkoutActivityAttributes.swift'), 'utf8')
    expect(inModule).toBe(inTarget)
  })
})
