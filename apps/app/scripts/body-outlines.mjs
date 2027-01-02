#!/usr/bin/env node
// The flat body's outlines, into the app: node scripts/body-outlines.mjs DIR
// DIR is react-native-body-highlighter 3.2.0 unpacked (`npm pack react-native-body-highlighter@3.2.0`; MIT, credited
// in Settings). Says which drawn shape is which muscle of the catalogue, and rounds every point to a whole unit: on
// the biggest body in the app a unit is a quarter of a point.
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

if (!process.argv[2]) throw new Error('Say where the package is: node scripts/body-outlines.mjs DIR')
const from = join(resolve(process.argv[2]), 'dist/assets')
const load = createRequire(import.meta.url)
const parts = { front: load(join(from, 'bodyFront.js')).bodyFront, back: load(join(from, 'bodyBack.js')).bodyBack }

// A part that is not here is drawn, but is no muscle: the head, hands, knees and feet.
const BY_SLUG = {
  abs: 'abdominals', obliques: 'abdominals', adductors: 'adductors', biceps: 'biceps', calves: 'calves', chest: 'chest',
  deltoids: 'shoulders', forearm: 'forearms', gluteal: 'glutes', hamstring: 'hamstrings', 'lower-back': 'lower-back',
  neck: 'neck', quadriceps: 'quadriceps', trapezius: 'traps', triceps: 'triceps', 'upper-back': 'middle-back',
}

// Where one shape of a part is another muscle of ours, by its place in the part's list.
const APART = {
  // The big one of three is the lats; the two by the shoulder blade are the middle back.
  'back upper-back left 1': 'lats',
  'back upper-back right 2': 'lats',
  // The small one above the hip.
  'back gluteal left 0': 'abductors',
  'back gluteal right 0': 'abductors',
  // The long strip between the outer thigh and the groin. Without it the thigh is half a thigh.
  'front adductors left 1': 'quadriceps',
  'front adductors right 1': 'quadriceps',
  // The inner half of the upper arm, seen from the front.
  'front triceps left 0': 'biceps',
  'front triceps right 0': 'biceps',
}

const NUMBER = '[\\s,]*(-?(?:\\d*\\.\\d+|\\d+))'
const STEP = {
  m: new RegExp(NUMBER.repeat(2), 'g'),
  l: new RegExp(NUMBER.repeat(2), 'g'),
  q: new RegExp(NUMBER.repeat(4), 'g'),
  c: new RegExp(NUMBER.repeat(6), 'g'),
  a: new RegExp(`${NUMBER.repeat(3)}[\\s,]*([01])[\\s,]*([01])${NUMBER.repeat(2)}`, 'g'),
}

// An arc as a curve with one control point, or as a line where it bends less than half a unit.
function arc([r, , , large, sweep, dx, dy]) {
  const chord = Math.hypot(dx, dy)
  if (chord < 4) return [dx, dy]
  if (large) throw new Error('An arc longer than half a circle')
  const bend = r - Math.sqrt(Math.max(0, r * r - (chord * chord) / 4))
  if (bend < 0.5) return [dx, dy]
  const out = ((sweep ? 2 : -2) * bend) / chord
  return [dx / 2 + dy * out, dy / 2 - dx * out, dx, dy]
}

// Every point is rounded where it stands, not its step, so that nothing drifts along an outline.
function rounded(d) {
  let [x, y] = [0, 0]
  let start = [0, 0]
  let [rx, ry] = [0, 0]
  let out = ''
  for (const [, command, rest] of d.matchAll(/([a-z])([^a-z]*)/gi)) {
    if (command === 'z') { out += 'z'; [x, y] = start; [rx, ry] = start.map(Math.round); continue }
    if (!'Mmlqca'.includes(command)) throw new Error(`Not known here: ${command}`)
    for (const found of rest.matchAll(STEP[command.toLowerCase()])) {
      const n = found.slice(1).map(Number)
      if (command === 'M' || command === 'm') { [x, y] = start = command === 'M' ? n : [x + n[0], y + n[1]]; [rx, ry] = start.map(Math.round); out += `M${rx} ${ry}`; continue }
      const points = command === 'a' ? arc(n) : n
      const steps = points.map((v, i) => Math.round(v + (i % 2 ? y : x)) - (i % 2 ? ry : rx))
      if (steps.some((v) => v)) out += { 2: 'l', 4: 'q', 6: 'c' }[steps.length] + steps.join(' ').replace(/ -/g, '-')
      x += points.at(-2); y += points.at(-1)
      rx += steps.at(-2); ry += steps.at(-1)
    }
  }
  return out
}

const lines = ['// Written by scripts/body-outlines.mjs. Do not edit.',
  '// Outlines: react-native-body-highlighter, Copyright (c) 2022 ELABBASSI Hicham, MIT License.', '',
  '/** Each muscle\'s outlines on a side, and under `rest` what is no muscle. */', 'export const OUTLINES = {']
for (const [side, list] of Object.entries(parts)) {
  const drawn = {}
  for (const { slug, path } of list) for (const half of ['common', 'left', 'right']) (path[half] ?? []).forEach((d, i) => {
    const muscle = APART[`${side} ${slug} ${half} ${i}`] ?? BY_SLUG[slug] ?? 'rest'
    drawn[muscle] = (drawn[muscle] ?? '') + rounded(d)
  })
  lines.push(`  ${side}: {`, ...Object.entries(drawn).map(([m, d]) => `    '${m}': '${d}',`), '  },')
}
writeFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/components/figures/outlines.generated.ts'), [...lines, '} as const', ''].join('\n'))
