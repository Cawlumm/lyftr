// Prints the `env` of a build profile in eas.json as NAME=value lines, with what it extends.
//   node scripts/profile-env.mjs testflight
import { readFileSync } from 'node:fs'

const { build } = JSON.parse(readFileSync(new URL('../eas.json', import.meta.url), 'utf8'))
const envOf = (name) => {
  const profile = build[name]
  if (!profile) throw new Error(`eas.json has no build profile "${name}".`)
  return { ...(profile.extends && envOf(profile.extends)), ...profile.env }
}
for (const [name, value] of Object.entries(envOf(process.argv[2]))) console.log(`${name}=${value}`)
