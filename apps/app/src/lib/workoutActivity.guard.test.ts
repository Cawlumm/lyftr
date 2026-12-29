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

// The iPhone's bundle id will change before the first build for a real iPhone. app.json is the one
// place it is written: the extension's id is relative to it, the proof script reads it from there.
describe('the bundle id', () => {
  it('is written nowhere in what the Live Activity added', () => {
    const { readdirSync, statSync } = jest.requireActual<typeof import('fs')>('fs')
    const app = join(__dirname, '..', '..')
    const repo = join(app, '..', '..')
    const id: string = JSON.parse(readFileSync(join(app, 'app.json'), 'utf8')).expo.ios.bundleIdentifier
    const files: string[] = []
    const walk = (path: string) => {
      if (statSync(path).isDirectory()) readdirSync(path).forEach((name) => walk(join(path, name)))
      else files.push(path)
    }
    ;[
      join(app, 'modules/workout-activity'), join(app, 'targets'), join(app, 'scripts/ios-sim-proof.sh'),
      join(app, 'scripts/ios-sim-state.py'), join(app, 'scripts/ios-sim-locate.py'), join(repo, '.github/workflows/ios-sim.yml'),
      join(repo, 'docs/guides/live-activity.md'), join(__dirname, 'workoutActivity.ts'), join(__dirname, 'workoutActivitySample.ts'),
    ].forEach(walk)
    expect(files.length).toBeGreaterThan(15)
    expect(files.filter((file) => readFileSync(file, 'utf8').includes(id))).toEqual([])
  })
})
